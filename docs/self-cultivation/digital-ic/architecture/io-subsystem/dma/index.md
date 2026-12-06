# DMA

## I. DMA Engine Concepts

### 1.1 总线上的定位

在 SoC 中，总线型 DMA 的端口在逻辑上分为**控制面**和**数据面**，分别挂在不同的总线上：

*   **控制面（作为 Slave / Subordinate 从设备）**：挂载在低速外设总线 **APB4** 或 **AHB-Lite**（或 AXI4-Lite）上。CPU 通过这个接口读写 DMA 内部的寄存器（配置源地址、目的地址、传输长度、启动开关等）。
*   **数据面（作为 Master / Manager 主设备）**：挂载在高速系统互联总线（**AXI3 / AXI4 Crossbar** 或 **NoC**）上。DMA 自己充当总线的主动发起者，直接向 DDR 控制器、片上 SRAM、Flash 或其他挂载在总线上的外设发起读和写事务。
    *   *注：很多高性能 DMA（例如 `DW_axi_dmac` 可配双 Master）会有 **2 个 Master 接口**，一个专门负责读（或接某层总线），一个专门负责写（或接另一层总线），从而实现读写并发或跨总线域搬运。*

### 1.2 接口信号

如果打开这种 DMA 顶层模块的 Verilog/SystemVerilog 代码，它的接口通常由以下 **5 组信号**组成：

1.  **时钟与复位（Clock & Reset）**
    *   `aclk`, `aresetn`（AXI 数据主接口时钟/复位）
    *   `pclk`, `presetn`（APB 寄存器从接口时钟/复位，有些 IP 支持异步跨时钟域）
    *   `core_clk`（核心逻辑时钟，有时与 `aclk` 合并）
2.  **寄存器配置从接口（Slave Interface，假设为 APB4）**
    *   `paddr[31:0]`, `psel`, `penable`, `pwrite`, `pwdata[31:0]`, `pstrb[3:0]`（输入）
    *   `prdata[31:0]`, `pready`, `pslverr`（输出）
    *   *位宽通常是固定的 32-bit（或 64-bit），因为只配寄存器，不需要高带宽。*
3.  **数据搬运主接口（Master Interface，假设为 128-bit AXI4）**
    *   **读地址通道 (AR)**：`arid[ID_W-1:0]`, `araddr[ADDR_W-1:0]`, `arlen[7:0]`, `arsize[2:0]`, `arburst[1:0]`, `arcache`, `arprot`, `arvalid`, `arready`
    *   **读数据通道 (R)**：`rid[ID_W-1:0]`, `rdata[127:0]`, `rresp[1:0]`, `rlast`, `rvalid`, `rready`
    *   **写地址通道 (AW)**：`awid[ID_W-1:0]`, `awaddr[ADDR_W-1:0]`, `awlen[7:0]`, `awsize[2:0]`, `awburst[1:0]`, `awcache`, `awprot`, `awvalid`, `awready`
    *   **写数据通道 (W)**：`wdata[127:0]`, `wstrb[15:0]`, `wlast`, `wvalid`, `wready`（注意：128bit 等于 16 字节，所以字节掩码 `wstrb` 是 16bit）
    *   **写响应通道 (B)**：`bid[ID_W-1:0]`, `bresp[1:0]`, `bvalid`, `bready`
4.  **外设硬件握手接口** *(注：如果是纯内存到内存的 `SYS_UDMA`，此接口会被裁剪掉；如果是支持外设搬运的 DMA 则必有)*
    *   `dma_req[M-1:0]`（外设 -> DMA）：例如 UART 接收 FIFO 满了，拉高请求信号通知 DMA 来取数据。
    *   `dma_ack[M-1:0]`（DMA -> 外设）：DMA 读完/写完本次请求的数据后，回发应答脉冲清除请求。
    *   `dma_last` / `dma_single`（可选，指示最后一次传输或单字节请求）。
5.  **中断信号**
    *   `intr`（或者分通道输出的 `ch_intr[7:0]`）：接往 CPU 的中断控制器（如 PLIC/GIC），在搬运完成或总线出错时通知 CPU。

### 1.3 功能结构与工作原理

![dma work structure](./assets/dma_engine.d2){layout="tala"}

*   **工作流程**：
    1.  **配置**：CPU 通过 APB 接口把 Ch0 的源地址（SAR）、目的地址（DAR）、总字节数（BLOCK_TS）、突发大小（Burst Size）写入 Ch0 寄存器，并将 Ch0 使能置 `1`。
    2.  **读数据**：Ch0 的状态机向仲裁器申请使用 AXI Master 读通道，在总线上发出 `AR` 请求（比如 `araddr=0x8000_0000`, `arsize=4` 即 16 字节/拍，`arlen=15` 即连续读 16 拍），从源端把数据读回并暂存进 **Ch0 专属的内部 FIFO**。
    3.  **位宽对齐与打包（关键步骤）**：由于源和目的地址可能非对齐，或者源是 32-bit 外设而目的是 128-bit DDR，数据会在 FIFO 内部经过**移位器（Shifter）和拼包逻辑**重新对齐打包。
    4.  **写数据**：当 Ch0 FIFO 攒够了一定水位（Watermark），状态机申请 AXI Master 写通道，发出 `AW` 和 `W` 事务将数据写入目的地址，并等待 `B` 响应确认。
    5.  **结束与中断**：计数器归零后，Ch0 产生中断通知 CPU（如果开启了**链表 Scatter-Gather 模式**，则会自己通过 AXI 读通道去内存抓取下一段链表描述符，继续自动搬运）。


!!! Example "实例分析：`128bit DW SYS_UDMA(8ch)`"
    “128bit DW”是什么意思？为什么只写一个数字而不指明是 S2MM 还是 MM2S？

    *   **缩写含义**：在这里，**`DW`** 通常是 **Data Width** 的缩写。
    *   **为什么只有一个 128bit，不分输入输出或 S2MM/MM2S？**
        1. 在 Xilinx FPGA 的 **AXI DMA（流式 DMA）** 里，DMA 像一座桥，一头连 DDR（`M_AXI_MM2S` / `M_AXI_S2MM`），另一头连加速器的数据流接口（`M_AXIS` / `S_AXIS`）。因为两侧协议不同、方向固定，必须分别标出两边的位宽（比如 Memory 侧 128bit，Stream 侧 64bit）。
        2. 而在 SoC 的 **总线型 DMA**（如 `SYS_UDMA`、`DW_axi_dmac`）中，**根本没有独立分开的 S2MM 和 MM2S 数据端口**！它的“输入”和“输出”走的都是标准的总线读写通道（AXI 的 `RDATA` 和 `WDATA`，或者独立的 Read Master / Write Master）。
            *   在 AXI 总线协议中，读数据线（`RDATA`）和写数据线（`WDATA`）是对称的，位宽都必须与所挂载的系统总线（Crossbar）匹配——在这里就是 **128-bit**。所以规格书只需要写一个 `128bit DW`，就代表**该 DMA 单拍总线读写的数据位宽是 128 位（16 Bytes/cycle）**，配合时钟频率就能算出它的理论峰值搬运带宽（`16 Bytes × Freq`）。

### 1.4 Channel

上面的“8ch”是什么意思？每个 Channel 都有独立接口吗？能同时完成 8 组并行传输吗？

**8ch（8 Channels）的意思**：表示这个 DMA 引擎内部有 **8 套独立的控制上下文（寄存器组）和状态机**（通常还有各自独立的或按配额划分的 Channel FIFO）。在软件驱动眼里，它就像 8 个互不干扰的虚拟 DMA。

*   **每个 Channel 都有独立的总线接口吗？——不是：**
    *   如果 8 个通道每个都拉出一套 128-bit 的 AXI Master 端口，系统总线就需要多出 8 个高频宽的主节点，芯片面积、功耗和布线拥塞会完全失控。
    *   因此，集中式 DMA 内部采用 **多通道复用** 架构：**8 个 Channel 在 DMA 内部共享顶层的 1 套（或读写分离的 2 套）128-bit AXI Master 物理接口**，由内部的**通道仲裁器**按优先级或轮询（Round-Robin）调度谁上总线。
    *   *(例外)*：如果是带外设请求功能的 DMA，每个通道可以引出极轻量的 1-bit `dma_req`/`dma_ack` 握手线接给外设，但**数据通路本身依然走共享的 AXI Master 总线**。
*   **能“同时”完成 8 组并行独立的传输吗？——逻辑上可以，物理总线上是“并发交织”而非“8倍带宽物理并行”**
    *   **逻辑/软件层面（绝对独立）**：软件可以同时启动 Ch0 ~ Ch7 执行 8 个毫无关系的任务。哪怕 Ch0 因为等待某个慢速条件而暂时停滞，Ch1 ~ Ch7 依然会正常运行，互不阻塞。
    *   **物理总线层面（分时复用 + 流水线交叠）**：同一拍时钟内，一条 128-bit 的写通道（`WDATA`）只能传输某一个通道的 128-bit 数据。因此，**8 个通道的总带宽上限受限于总线本身的 128-bit 物理带宽**（不可能变成 `8 × 128bit`）。
    *   **但为什么多通道依然能大幅提速？** 这要归功于 AXI 总线的 **Outstanding** 和 **不同 ID 乱序/交织（Out-of-order / Interleaving）** 机制。比如 Ch0 发出读 DDR 的 `AR` 请求后，DDR 需要几十个周期才返回数据；在等待期间，DMA 不必傻等，仲裁器立刻让 Ch1、Ch2 也通过 `AR` 通道把读请求发出去。只要 8 个通道分配不同的 AXI ID，它们就能在流水线上高度并行交叠，把 128-bit 总线的有效带宽彻底吃满。

### 1.5 DMA 传输形式

**MM2S** 和 **S2MM** 只是**流式 DMA（AXI <-> AXI-Stream）**中的概念。而在完整的 SoC 芯片世界中，DMA 的传输形式要丰富得多，主要从 **“端到端类型”** 和 **“调度模式”** 两个维度来划分：

#### 维度 A：按源端与目的端类型划分

1.  **M2M（Memory-to-Memory，内存到内存）**
    *   例如：DDR <-> 片上 SRAM，或者某核的本地存储 <-> 系统共享 SRAM。
    *   特点：源和目的都“随时就绪”，不需要任何握手信号，DMA 直接开足马力用最大 Burst 突发搬运。
2.  **P2M（Peripheral-to-Memory，外设到内存）**
    *   例如：ADC 采样结果、UART 接收缓冲区、SPI 接收 FIFO -> 搬入 SRAM。
    *   **它就是总线世界里的 S2MM**！区别在于它不用独立拉一根 Stream 数据线，而是外设通过 `dma_req` 喊一声“我有数据了”，DMA 就通过 AXI/AHB 总线去读取外设映射在地址空间里的 FIFO 数据寄存器（**固定地址读**），再写入内存（**递增地址写**）。
3.  **M2P（Memory-to-Peripheral，内存到外设）**
    *   例如：把内存里的音频数据搬给 I2S/DAC，或者把数据包搬给以太网/SPI 发送口。
    *   **它就是总线世界里的 MM2S**！外设发送 FIFO 空了发 `dma_req`，DMA 从内存递增读出数据，通过总线写入外设的 TX 数据寄存器（**固定地址写**）。
4.  **P2P（Peripheral-to-Peripheral，外设到外设）**
    *   例如：传感器 SPI 接口收到的原始数据，不经内存暂存，直接搬给硬件加密/滤波加速器，或者直接送给 DAC 输出。源端和目的端都受硬件握手信号流控（Flow Control）。

#### 维度 B：按高级寻址与调度模式划分

除了单次连续块的搬运，现代 DMA 的每个通道通常还支持以下高阶形式：

*   **Scatter-Gather / Linked-List（链表传输）**：操作系统分配的内存物理地址往往是不连续的碎片。软件只需在内存里建好一个 Descriptor 链表，DMA 搬完第一块后，**自己通过总线去内存读下一个链表节点**，自动配置下一段搬运，全程无需 CPU 介入中断。
*   **2D / Stride**：极其常见于图像处理和 AI NPU。比如从一张 `1920×1080` 的大图里扣出一个 `128×128` 的小方框，每次搬完一行 128 像素后，地址自动跳过一个固定的步长（Stride）直接跳到下一行的起始位置。
*   **Circular / Auto-Reload（环形/自动重载传输）**：常用于音频播放或传感器持续采集，搬完指定长度后硬件自动把地址指针和计数器复位回起点，配合半满/全满中断实现无感循环。