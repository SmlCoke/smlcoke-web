# Control Architecture

## I. CPU-GPU 异构计算系统

![assets/cpu-gpu-heterogeneous-computing.png](assets/cpu-gpu-heterogeneous.webp)

- 一个 CPU 处理器通过 PCIe 连接多张 GPU 卡，形成异构计算系统
- CPU 负责控制和调度，GPU 负责大规模并行计算
- GPU 执行需要用到的初始指令和数据位于 CPU 内存，通过 PCIe 总线传输到 GPU 内存中
- 图中的“设备端存储器”就是 GDDR，显存，又称“全局存储器”。GDDR 用于存储 GPU 执行的指令和数据。

展开 GPU 内部：

![gpu-internal](assets/gpu-internal.webp)

1. 每一块全局存储器（GDDR）静态绑定一块 L2 Cache。但是所有 L2 Cache 连接到同一个互连网络——因此各 SM/CU 可**以访问任意一块 L2 Cache 和 GDDR，而且访问延迟相同**，因此这是 **UMA（统一内存访问）架构**。
2. 线程块调度器负责**将线程块（指令和数据）分配到 SM/CU 上执行**。
3. **可编程多处理器**：例如 NVIDIA GPU 的 **SM (Streaming Multiprocessor，流式多处理器)** 或 AMD GPU 的 **CU (Compute Unit，计算单元)**。
4. **流处理器**：每个 SM/CU 内部有多个**流处理器（SP，Stream Processor）**，也称为 CUDA Core (NVIDIA) 或者 PE (Processing Element, AMD)，支持整型、浮点、特殊函数、矩阵运算等多种不同类型的计算。**流处理器负责流水线化执行指令**。因此每个 SP 内部的结构与 CPU 内部结构类似：指令缓存、Issue 单元、RF、Load/Store 单元、ALU、互连、L1-Cache。 

## II. GPGPU 层级

> 以下硬件层级参考 NVIDIA GPU 架构。

### 2.1 GPU 芯片层级

#### 2.1.1 硬件资源归属

* **GigaThread Engine**：全局工作调度器，负责接收来自 CPU 的 Kernel 启动指令，把编程模型里的 Block 分发到各个空闲的 SM 上。
* **L2 Cache**：见上图。全芯片**所有 SM 共享的统一片上缓存**，是跨 SM、跨 Block 数据一致性与原子操作的核心汇聚点。
* **Memory Controllers & PHY**：连接片外高带宽显存 GDDR，以及 PCIe / NVLink 外部互联接口。

#### 2.1.2 编程模型映射

* **对应编程层级**：**Grid**，线程网格。
* **驻留与多实例并发**：通过 **CUDA Streams / Hyper-Q / MPS** 等机制，同一颗 GPU 芯片上可以**同时驻留并并发执行多个不同的 Grid（多个 Kernel）**。只要前一个 Grid 没把全芯片所有 SM 的资源占满，GigaThread Engine 就**会把其他 Grid 的 Blocks 填进空闲 SM 中**。

---

### 2.2 GPC / TPC 簇层级

#### 2.2.1 硬件资源归属

* **物理拓扑**：一颗 GPU 芯片划分为若干个 **GPC (Graphics/GPU Processing Cluster)**，每个 GPC 下包含若干 **TPC (Texture Processing Cluster)**。**每个 TPC 包含多个 SM**。
* **SM-to-SM 专用网络**：同一个 GPC 内的多个 SM 之间有一条低延迟直连片上网络，支持直接读写彼此的 Shared Memory。

#### 2.2.2 编程模型映射

* **对应编程层级**：**Thread Block Cluster**
* **驻留与多实例并发**：
    * **驻留**：一个 Cluster 内的所有 Thread Blocks 必须被**同时调度并共同驻留**在同一个 GPC 内的不同 SM 上。
    * **多并发**：只要 GPC 内的 SM 资源充足，一个 GPC 可以**同时驻留多个 Cluster**。

---

### 2.3 SM 层级

SM 是 GPGPU 中 **“数据共享与 Block 级同步”** 的核心物理边界。SM 通常分为多个相同的 Sub-core（通常 4 个）。

#### 2.3.1 硬件资源归属

以下资源位于 **SM 级**，被其内部的 **4 个 Sub-core 共同享有**：

* **L1 Instruction Cache**：存放从 L2 取来的指令块，喂给下属 4 个 Sub-core 的 L0 I-Cache。
* **Constant Cache**：常量缓存，缓存只读常量数据。
* **Unified L1 Data Cache / Shared Memory / Texture Cache**：现代 NVIDIA GPU 将它们做在**同一块**高带宽多 Bank 片上 SRAM 阵列中，允许根据内核需求**动态划定** Shared Memory 与 L1D 的容量比例。

* **Hardware Barrier Unit**：提供一组硬件计数器，实现同一个 Block 内跨 Sub-core 的线程同步（`__syncthreads()`）。
* **MIO（Memory I/O）与 Coalescing 仲裁前端**：负责汇聚并仲裁来自 4 个 Sub-core 的**访存请求**，对接到 L1D / Shared Memory 或发往 L2。
* **TMA**：Tensor Memory Accelerator，位于 SM 级的**专用异步 DMA 硬件引擎**，无需消耗 Thread 算力即可在 Global Memory 和 Shared Memory 之间搬运多维张量块。
* **CTA 分发逻辑**：**将分配到本 SM 的 Block 拆分成若干 Warp**，通常以轮询方式静态指派给下属的 4 个 Sub-core。

#### 2.3.2 编程模型映射

* **对应编程层级**：**Thread Block**。一个 Thread Block 的所有线程都严格绑定在**单个 SM** 上。
* **“驻留”含义**：当 GigaThread Engine 决定让一个 Thread Block 在某 SM 上“驻留”时，必须在发射前为其**一次性静态锁定**其整个生命周期所需的全部硬件资源，直到该 Block 彻底退出才会释放：
    1. 所需的 **Shared Memory 容量**；
    2. 所需的 **Register File 空间**（在其所辖 Sub-core 的 64KB RF 中划拨，按 Warp 粒度对齐分配）；
    3. 所需的 **Warp 硬件上下文槽位**（PC 表与状态槽位）；
    4. 1 个 **Hardware Barrier 槽位**。
* **多实例并发能力**：
    * **可以同时驻留多个 Thread Blocks**。实际能驻留多少个取决于 SMEM、RF、Warp Slots、Block Slots 中的最稀缺项。
    * **意义**：**Block A** 在等 Barrier 或长访存时，SM 上的 4 个 Sub-core 可以无缝切换去执行同 SM 上驻留的 **Block B 的 Warp**。

---

### 2.4 Sub-core 层级

**Sub-core 是 GPGPU 中完整“指令流水线”的真正物理宿主**（类似一个深度硬件多线程、顺序发射的宽 SIMD 核）。

#### 2.4.1 硬件资源归属

这里我们专门**按照指令流水线的阶段来划分** Sub-core 内部的硬件资源（只列出关键资源）：

1. **取指 (Fetch)**：L0 I-Cache，IBuffer，Warp PC & SIMT 状态表。
2. **译码与冒险检测**：**Instruction Decoder**，**Scoreboard（记分牌）**、Dependency Counters。
3. **调度与发射 (Schedule & Issue)**：**Warp Scheduler**，Dispatch Unit。
4. **读操作数 (RF Read)**：RF，位于 Sub-core 级的高容量多 Bank SRAM。
5. **执行 (Execute)**：**各类功能单元 Pipe**（见第 2.5 节）。
6. **写回 (Writeback)**：Writeback 总线与仲裁器。

#### 4.2 编程模型映射

* **对应编程层级**：**Warp**。
* **“驻留”含义**：指一个 Warp 占据了 Sub-core 内的 1 个 **Warp Slot**。它的所有线程寄存器都**物理常驻在 RF 里**，PC 和活跃掩码常驻在调度表里。当 Warp 切换时**不需要像 CPU 那样把上下文保存/恢复到内存，实现 0 周期上下文切换**——这一点就是 GPGPU 快速线程切换的硬件基础。
* **多实例并发能力**：
    * **驻留**：同时驻留多个 Warps。
    * **单拍发射**：**每拍** Warp Scheduler 只挑 **1 个 Warp** 发射 **1 条指令**。
    * **In-flight**：因为后端不同的功能管线（FP32、INT32、Tensor Core、LD/ST）相互独立且有多级流水深度，**多个不同 Warps 的指令可以同时在 Sub-core 内部的不同管线/不同流水级上并行执行**。

---

### 2.5 指令流水线后段

这是最容易被误解的一层。它**仍属于 Sub-core 层级**，但是值得单独拿出来讨论，因为它是**真正的“执行单元”**，而且是**多线程流水线的核心所在**。

#### 2.5.1 功能单元 Pipe

Sub-core 发射出去的 Warp 指令，会按指令类型路由到以下某一类独立 Pipe：

1. **常规矢量计算管线**：FP32 Pipe、INT32 Pipe、FP64 Pipe、SFU Pipe。
2. **Tensor Core**：粗粒度矩阵乘加单元（如每个 Sub-core 配备 1 个）。它**不对应单个 Thread**，而是由整个 Warp 协同输入数据并完成一个 Matrix Tile 的运算。
3. **LD/ST Pipe**：每个 Sub-core 通常只有 4~8 个 LD/ST 单元。它接收**整条 Warp 的访存请求**，连同 SM 级的 MIO 一起完成 Memory Coalescing，将 Warp 中各个线程地址合并成最少的 Cache Line 事务。

俗称的 **SP** 或 **CUDA Core**，在微架构本质上仅仅是 **1 个标量算术流水线数据通路**——在现代 NVIDIA 架构中通常专指 **1 个 32-bit 浮点乘加器**。它**没有**独立的 I-Cache、**没有**私有的 RF、**没有**独立的 LSU、**没有** PC 和控制译码逻辑。它只包含组合逻辑运算器及流水线级寄存器。

> *没错，上面的那个 FP32 Pipe 其实就是我们耳熟能详的 **CUDA Core**。虽然叫它 **"Core"**，但它不是一个微型 CPU Core，而就是**一个简简单单算 FP32 运算的 Pipe 通路**。至于为什么 NVIDIA 要专门给 FP32 Pipe 起一个 **"CUDA Core"** 这么高级的名字，这涉及到 NVIDIA 的市场营销策略和一些架构历史变革，这里不展开*。

#### 2.5.2 编程模型映射

* **对应编程层级**：**Thread（逻辑上对应 Warp 内的某一个 Lane）**。
* **硬件时分复用**：例如编程模型里一个 Warp 有 32 个 Thread，但 Sub-core 物理上的 Lane 数量并不总是 32：
    
    > 1. **1:1 全宽吞吐**：如 H100 每个 Sub-core 有 **32 个 FP32 CUDA Cores**，那么一条 32 线程的 FP32 Warp 指令在 **1 个周期内**就能全部进入这 32 个物理通道。
    > 2. **多拍时分复用**：如 V100 / A100 每个 Sub-core 只有 **16 个 FP32 CUDA Cores**，一条 32 线程的 FP32 Warp 指令会被 **Dispatch Unit** 拆成前后两批（各 16 个线程），**连续占用 2 个时钟周期**流过这 16 个物理核心。同理，如果 Sub-core 只有 8 个 FP64 单元或 4 个 SFU，一条 Warp 指令就需要 **4 拍或 8 拍**才能吞吐完成。

* **多实例并发能力**：在单一流水线阶段上，1 个 CUDA Core 只能处理 1 个 Thread 的数据；但由于算术通道本身是**深度流水化**的（例如 4 级流水线），同一条 Warp 周期之后发射的另一个 Warp 的对应 Thread，可以紧接着占据该 CUDA Core 的前一级流水段（**流水线级并发**）。


## III. GPGPU 指令流水线

目前的 GPGPU 架构中，**指令流水线按照 Warp（线程束）的粒度进行执行**，各个 Warp 相互独立。
与标量流水线类似，同样应该包含：fetch, decode, issue, execute, writeback 等阶段。不同的是，GPGPU 的指令流水线是**多线程流水线**，每个 Warp 内部有多个线程同时执行同一条指令。

参见如下指令流水线架构：

![pipeline-architecture](assets/pipeline-architecture.webp)

**取指和执行的宽度不同**——相比于标量流水线，这是 GPGPU 最大的特点：

1. Fetch, Decode, Issue 阶段：每个 Warp 内部的 32 个线程**同时执行同一条指令**，因此在 Fetch、Decode、Issue 阶段，**每个 Warp 只需要一次指令获取和译码**。
2. 只有到 Execute 阶段，32 个线程**会分成 32 路**（每个线程独立功能单元），取各自的数据完成计算以及写回。
3. 整个过程中，我们并没有看到在 Superscalar 中极复杂的：Branch Predictor, Reservation Station, Reorder Buffer 等模块——**GPGPU 不用这些极为复杂的控制行为来提升性能，它靠的是线程间的快速切换**

下面我们简单拆解下这条流水线上的各个模块：

### 3.1 前段：取指与译码

1. **取值单元**：首先，**每一个 Warp 需要有一个 PC**，因此不同于标量流水线，GPGPU 的指令 **Pipeline 包含多个 PC 寄存器**。例如：`Warp 0: PC0, Warp 1: PC1, Warp 2: PC2, ...`。
    - 例如一个程序被划分为 1024 个 Threads，**按照 32 个 Threads 为一个 Warp 来组织**，则有 32 个 Warp，每个 Warp 有一个 PC 寄存器，**因此就需要 32 个 PC**。
2. **指令缓存**：就是 **L0 I-Cache**，它的指令来源可能是 SM 级 L1 I-Cache，用途是减少从 GDDR 中读取指令的次数。
3. **译码单元**：对指令缓存中取出的指令进行解码，并将解码后的指令放入指令缓冲区（IBuffer）。
4. **指令缓冲**：I-Buffer。用于暂存解码后的指令，等待 Issue。这里会**存放多个来自不同 Warp 的指令**。每个指令条目一般包含解码后的指令和两个标记位：
    - **valid**: 表示该指令是有效的已解码为发射指令
    - **ready**: 表示该指令已经**就绪可以发射**。这里的就绪指的是：
 
### 3.2 中段：调度与发射

1. **调度单元**：调度单元通过 Warp Scheduler 来选择 IBuffer 中的就绪指令发射执行。发射会从 RF 中**读取源寄存器**传送给执行单元。为了确保指令可以执行，调度单元需要检查：
    - 没有 Thread 在等待**同步栅栏**。
    - 没有数据相关导致的竞争和冒险。
2. **记分牌（scoreboard）**：用于**检查指令之间可能存在的相关性依赖**，例如 WAW 和 RAW。例如经典的记分牌算法会**检测每个目标寄存器的写回状态**确保该寄存器写回完成前不会被读取或写入，避免后续指令的读操作或写操作引发 RAW 或 WAW 冒险。
3. **分支单元和 SIMT 堆栈**：分支单元利用**活跃掩码（active mask）** 和 SIMT 堆栈来对各个线程的执行进行单独控制，进而解决指令中存在条件分支的情况。
    - 例如，活跃掩码用于指示哪个线程应该执行、哪个线程不该执行。它普遍采用 one-hot 编码形式，**每一位对应一个线程的条件判断结果**。活跃掩码会发送给发射单元，用于指示**该发射周期的 Warp 中那些线程需要执行**，从而实现分支线程的独立控制。
4. **寄存器文件**

### 3.3 后段：执行与写回

1. **计算单元**：即之前提到的功能单元 Pipe，此外还包含 Tensor Core, SFU 这些专用计算单元。
2. **LD/ST Unit**：GPGPU 提供了多种类型的片上存储空间，例如：Shared Memory, L1 D-Cache, Constant Cache, Texture Cache 等。存储访问单元对这些存储空间进行了统一管理。
    1. 如上面的指令流水线图：
        - **AGU** (Address Generation Unit) 负责**计算每个线程的访存地址**。
        - **地址合并单元**用于**将 Warp 内部的访存请求进行合并**，减少访存事务数量。这种方式充分利用了 **Spatial Locality**，即同一 Warp 内的不同线程访问的很可能就是连续地址，当他们合并成**大块的请求后**，按照 **Cache Line** 的粒度进行调度能够有效提高访存效率。
        - **MSHR (Miss Status Holding Register)** 功能与标量处理器中相同，用于**支持多个未完成的请求**，掩盖访存延迟。
    2. Shared Memory 是另一条路：冲突处理单元用于处理可能存在的 bank 冲突，并允许多个周期完成数据读取。 

!!! note "Warp Size"
    NVIDIA GPGPU 将 warp 的宽度设置为 32 个 Thread，AMD GPGPU 将 **wavefront** 的宽度设置为 64 个 **work-item**。

    Warp 的宽度选择会对性能产生影响。例如，假设 Warp 宽度变大，这意味着在同等 Thread 数量下，Warp 的数量会减少：

    - 这意味着**更少的取指操作**
    - 同时意味着**更少的 I-Cache miss 次数**
    
    但是：

    - 同一 Warp 内出现**条件分支**的概率越大，**Thread divergence** 的概率就越大，可能会对性能带来损失。

## IV. Warp Scheduling

我们的最终目标是所有线程都执行完，那么推进过程中有两种“推进状态”：

1. Warp 内部，**按照 PC 指令递进**，执行每个 Thread。
2. **Warp 之间快速切换**：一个 Warp 中途阻塞了（如因访问全局存储器 GDDR），可以切换到另一个 Warp 执行。 

即：GPU 的 SIMT 方式提供了一个**二维的调度空间**


![instruction-pipeline](assets/instruction-pipeline.webp)

Warp Scheduler 在**每一拍选择一个 Warp 发射一条就绪的指令**。而指令没有达到就绪，或者说 `ready=0` 的原因有很多种：

- Pipeline busy: 指令运行所需的**功能单元正忙**
- Texture busy: 纹理单元正忙
- Constant cache miss
- Instruction Fetch miss
- Memory Throttle: 有大量存储访问操作未完成，为了不加剧性能损耗导致存储指令无法下发。
- Memory Dependency: 由于请求资源不可用或满载导致 load/store 指令无法执行。
- Synchronization: 线程间同步导致的阻塞，例如 `__syncthreads()`。
- Execution Dependency: 由于指令间存在数据依赖，即输入值未就绪。

在众多就绪的 Warp 中，Warp Scheduler 是如何做出选择的呢？有两种经典的策略：

- **轮询**：对处于就绪的 Warp **赋予相同的优先级**，并按照轮询的策略**依次选择**处于就绪状态的 Warp 指令进行调度，完成后**再切换到下一个就绪 Warp**。如果中途遇到某个 Warp 指令未就绪，则继续**轮询到下一个 Warp 指令是否就绪**。
- **GTO**: **Greedy-Then-Oldest**。该策略允许一个 Warp **按照贪心策略一直执行**到不能执行为止。例如，当 Warp 遭遇了 Cache miss，此时 Scheduler **再选择一个最久未调度**的 Warp 来执行。

下面这张图展示了两种调度策略下的指令流序列：

![two-scheduling-policy](assets/two-scheduling-policy.webp)

### Important: Warp Scheduling 策略优化

在 GPGPU 架构中，数据的访存延迟仍然是影响性能的主要因素，而发掘数据局部性则是改善访存延迟的最有效手段之一。

在 SIMT 架构中，Kernel 函数中往往存在两种数据局部性：

- Intra-warp Locality：同一个 Warp 内的**不同 Thread 访问的数据**具有局部性。
- Inter-warp Locality：不同 Warp 之间的数据访问具有局部性。

例如数据被一个 Thread 被访问后，如果不久后会**再次被同一个 Warp 中的 Thread 访问**，则称为 Intra-warp Locality；如果不久后会**被另一个 Warp 中的 Thread 访问**，则称为 Inter-warp Locality。严格来说这里所谓的“再次访问”可能是这个数据本身，也可以是相邻地址的数据——**即 Cache Line 的粒度**。

这里无论是 Intra-warp Locality 还是 Inter-warp Locality，**都同时包含了 Spatial Locality 和 Temporal Locality 的概念**。所以说这里我们谈论的局部性实际上是套了两层的：

- 一层是**线程级局部性**，即 Intra-warp Locality 和 Inter-warp Locality；
- 另一层是**数据级局部性**，即 Spatial Locality 和 Temporal

Intra-warp Locality 的来源是 Warp 中的 Thread 往往是连续分配的，会**线性地访问连续的地址空间**，因而易于通过**合并操作**命中同一个 Cache Line；而 Inter-warp Locality 的来源是不同 Warp 之间往往也会有类似的连续特性。

轮询和 GTO 两种调度策略，正好分别对应了这**两种线程级局部性**：

- 轮询策略：**优先考虑 Intra-warp Locality**，因为它会**让同一个 Warp 内的 Thread 连续执行**，从而更容易命中同一个 Cache Line。
- GTO 策略：**优先考虑 Inter-warp Locality**，因为它会**让不同的 Warp 交替执行**，从而更容易命中同一个 Cache Line，**缩短 reuse-distance**。

然而，基本的调度策略往往并不能发挥好局部性又是从而提升访存效率和 GPGPU 吞吐率，我们通过如下一些案例来进行分析和优化手段设计。

---

#### 改善基本的轮询调度

考虑如下案例：

利用**轮询调度策略**对 16 个 Warp: $W0, W1, \ldots, W15$ 进行调度，每一个 Warp 中 $I_{0} \sim I_{k-1}$ 均为运算指令，无需访存；而 $I_{k}$ 为访存指令，且每个 Warp 的访存指令都需要多个个周期才能完成。

那么，Warp Scheduler 在调度时，会出现如下情况：

1. 首先，Scheduler 依次调度 $W0, W1, \ldots, W15$，每个 Warp 都会执行访存指令 $I_{0}$
2. 随后，又依次执行每个 Warp 的访存指令 $I_{1}$
3. ...
4. 直到执行到 $I_{k-1}$ 时，**流水线都没有阻塞**，因为全是计算指令
5. **但是！** 当我们执行到各个 Warp 的访存指令 $I_{k}$ 时：执行 $W0$，**因访存请求而阻塞**；执行 $W1$，**阻塞**；执行 $W2$，**阻塞**；... 执行 $W15$，**阻塞**。此时所有的 Warp 都在等待访存指令完成。如下图示意。

![polling-block-example](assets/polling-block-example.webp)

显然 $W0$ 的访存操作几乎不可能在 16 个周期内完成，而此时也**没有更多可供调度的 Warp 来隐藏访存延迟**，这**导致流水线陷入了一段较长时间的空闲**，这说明基本的轮询调度策略对长延迟访存操作的处理能力是非常有限的。

我们假设 $I_{k}$ 的访存周期是 $N$、$I_{0}\ldots I_{k-1}$ 每条指令只需要 1 个周期，那么轮询调度就会造成流水线停滞，停滞周期为：$N-16$

##### 两级轮询调度

我们将所有 Warps 分为固定大小的组，组间**基于优先级顺序的策略进行调度**，本质上还是轮询：

1. 在初始条件下，第 0 组优先级最高、第 1 组次之...
2. 第 0 组优先得到调度，当该组中所有 Warp **依次执行到访存指令时，将该组的优先级降至最低**，同时赋予第 1 组最高优先级，组内每个每个 Warp 依旧按照轮询策略调度。

调度器通过修改各组的优先级，切换到下一个优先级最高的组并执行，达到了隐藏延迟、缩短流水线空闲时间的目的。

如下图的实例。

依旧采用上面案例的配置。这一次将 $W0, W1, \ldots W15$ 分为 2 组，每组 8 个 Warp。第 0 组初始拥有最高优先级。

1. 第 0 组组内按照**轮询策略**依次执行各个 Warp 的指令 $I_0$, $I_1$, $$\ldots, I_{k-1}$，此时流水线没有阻塞。
2. 直到第 0 组的**所有 Warp** 执行到访存指令 $I_k$ 时，**第 0 组的优先级被降至最低**，第 1 组的优先级被提升至最高。此时，组 0 的所有 Warp 的访存请求均已发出。
3. 与此同时，组 1 开始调度，此时组 1 内部各 Warp 的指令 $I_{0}, I_{1}, \ldots, I_{k-1}$ **均还未执行，可供调度**，从而可以更好地隐藏第 0 组访存操作带来的长延迟。

因此两级轮询调度在这种案例下总用时更短，原因就是**在第 0 组的所有 Warp 都阻塞等待访存时，调度器可以切换到第 1 组执行其计算指令，从而隐藏访存延迟**。


## V. Thread Block Scheduling

与 Warp 调度类似，Thread Block 由 **GigaThread Engine** 调度。GigaThread Engine 会将 Thread Block 分配到各个 SM 上执行，进而 SM 内部的 Warp Scheduler 会调度该 Block 内的各个 Warp。

一个 SM 内部可以驻留 Thread Block 的数量是有限的，取决于 SM 内部的资源限制，例如：

- 一个 SM 能够驻留的最大 Thread 数量
- 一个 SM 能够驻留的最大 Thread Block 数量
- 一个 SM 内部的 RF 大小
- 一个 SM 内部的 Shared Memory 大小

与 Warp Scheduling 类似，Thread Block 的调度也有**轮询和 GTO** 两种策略。参加下图：

![thread-block-scheduling](assets/thread-block-scheduling.webp)

这里的调度策略是：

1. 第一项表示 **Thread Block 的调度策略**，例如 Polling 或 GTO。
2. 第二项表示 **Thread Block 内部的 Warp 调度策略**，例如 Polling 或 GTO。

1. **对于情况 (a)**
    - **TB GTO，Warp 也 GTO**。我们假设**存在 4 个 TB**，并且都属于同一个 Kernel。
    - 这样，TB0 执行到访存指令时，切换 TB1；TB1 执行到访存指令时，切换 TB2......
    - 可以发现，如果 TB2 执行到访存指令时，TB0 的访存请求已经完成了，**此时 TB0 可以继续执行**。也就是说，在这种情况下，SM 能够为 3 个 TB 提供很好的调度访存延迟隐藏。
    - 但整个过程中，TB4 并没有参与调度。
2. **对于情况 (b)**
    - **TB Polling，Warp GTO**。
    - 第一拍 TB0 执行，第二拍 TB1 执行，第三拍 TB2 执行，第四拍 TB3 执行...
    - 所有 TB 的所有 Warp 的计算指令都执行完毕时，各个 TB 就会依次进入访存状态。
    - 这其中有一个**问题**，我们观察上图 TB3 的访存，他在发起访存时，如果 L1 Data Cache 空间不够了，可能**随机替换掉 TB0 已经取来的部分数据**；下一拍换其他 TB 继续执行时，也会遇到类似的问题——Cache 中的数据被反复替换，访存请求反复发起，从而对性能产生影响。

> 上述案例分析仅作示例，这里不讨论 GPU 中的真正调度策略以及硬件实现。

## VI. Thread Divergence

**Thread Divergence（线程发散）** 指的是 Kernel 中存在 `if...else` 等分支语句导致的不同线程需要执行的指令路径可能存在不一致的情况。理想情况来说，我们希望同一个 Warp 中的所有线程同时执行同一指令，“整齐划一”地向前推进，这样可以充分利用 SIMD 的并行计算能力。然而，实际情况中，由于**不同线程的条件判断结果不同**，可能会导致同一个 Warp 内部的线程需要执行不同的指令路径，**在某些分支 Block 的执行周期，某些线程可以执行，但某些线程不能执行，这就会带来性能损失**。

### 6.1 Problem

我们观看如下示例了解 Thread Divergence 会造成什么影响。

![thread-divergence-example](assets/thread-divergence-example.webp)

由于分支指令存在，指令序列被划分为：A, B, C, D, E, F 几个 Basic Block。它们的执行关系是：

```d2 layout="tala" width="60%"
direction: down
A -> B: cond1
A -> F: cond1
B -> C: cond2
B -> D: cond2
C -> E
D -> E
E -> G
F -> G
G -> A
```

### 6.2 Solution 1: Predication

解决方式之一是**谓词执行**。

方法就是：在每个指令前添加一个谓词，**只有当谓词为真时，该指令才会被执行**。

1. **优点**：
    - 将 control flow 转化为 data flow
    - **消除分支**
2. **缺点**：
    - **只适合分支指令较少的情况**。如果嵌套分支较多，则谓词执行会带来大量的指令冗余，**增加了指令数量和取指开销**，从而降低了性能。
    - 控制复杂


### 6.3 Solution 2: SIMT Stack

> 这里只进行策略分析，不探讨微架构和硬件实现
> 不保证 NVIDIA 真实 GPU 架构中的策略与此一致

首先明确一个概念——**活跃掩码**：

- 每个 Warp 都有**活跃掩码**，其每一位用于指示**某个线程是否处于活跃状态**。
- 当某个线程不满足条件分支时，它的活跃掩码位**被置为 0**，表示**该线程不参与当前指令的执行**。
- 当某个线程满足条件分支时，它的活跃掩码位**被置为 1**，表示**该线程参与当前指令的执行**。

如下图所示，`A~G` 是不同的 Basic Block，我们假设只有 4 个线程在执行，Basic Block 编号后面的数字就是**活跃掩码**。

> 例如 `A: 1111` 表示 4 个线程都处于活跃状态，都要执行 Basic Block A；而 `B: 1100` 表示只有前两个线程处于活跃状态，后两个线程不参与 Basic Block B 的执行。

![instruction-execution-flow](assets/instruction-execution-flow.webp)

示例：所有线程都会执行 `A`，此时产生**分叉**，前三个线程需要执行 `B/1110`，而最后一个线程需要执行 `F/0001`，直到 `G/1111` 才会重新汇聚——这称之为**分叉线程的重聚点（reconvergent point）**。如果存在嵌套分支的代码，会使得已分叉的线程进一步分叉，如 `B/1110` 处需要再次分叉，形成 `C/1000` 和 `D/0110`，直到 `E/1110` 才会重新汇聚。

落实到执行周期上，就会呈现这样的情况：

![execution-flow-diagram](assets/execution-flow-diagram.webp)

可见，在分叉的 Basic Block 内，**只有部分线程处于活跃状态**，整个执行过程中**有大量周期是低效率的**，**并不是每一个线程都在干活**。

随着周期的推进和不同 Warp 指令的调度和执行，**活跃掩码也需要随之不断地更新**。而识别线程的**分叉点**和**重聚点**是管理活跃掩码的关键。**SIMT Stack** 就是为了解决这个问题而设计的，基本思想是：当线程发生分叉时，我们记下**重聚点**和各个线程的下一个 Basic Block，然后进入分叉；当同一个分叉点的所有分叉 Basic Block 执行完毕后，才可以执行重聚点 Basic Block。

SIMT Stack 的基本结构如下：

![simt-stack](assets/simt-stack.webp)

这里有几个重要字段：

- **RPC**: Reconvergent PC，表示**重聚点的 PC**，即所有分叉线程执行完毕后需要跳转到的 Basic Block 的 PC。
- **NPC**: Next PC，表示下一个 Basic Block 的 PC，即**当前分叉线程需要执行的 Basic Block 的 PC**。
- **Active Mask**：表示当前 Warp 的活跃掩码。

SIMT Stack 的行为是：

1. 当 Warp 执行到分叉点时，**先将重聚点 Block 压入，然后所有可能分支 Block 压入 Stack**，分支的压栈顺序没有固定要求。
2. 弹栈，执行对应分叉线程的 Basic Block，直到该分叉线程执行完毕，然后继续弹栈；
3. 所有分叉线程执行完毕后，弹出重聚点，执行。

中途如果遇到嵌套分支，按照上述流程执行即可。

### 6.4 Optimization

关于 SIMT Stack，有两种优化策略：

1. 寻找 **Frontier Reconvergent Point**，即更靠前的重聚点，尽早回到 SIMT 的状态。
2. 重组 Divergent Threads，以寻求更高的利用率

关于重聚点 Reconvergent Point，这里首先要提到 **IPDOM (Intermediate Post-Dominator)** 的概念：

- **Post-Dominator**: 在控制流图中，如果一个节点 `A` 开始达到终点 `EXIT` 的所有可能路径都必须经过节点 `B`，那么我们称节点 B 是节点 A 的 Post-Dominator，或者：“`B` **后支配** `A`”。
- **Intermediate Post-Dominator**: 在所有后支配 `A` 的节点中，**距离 `A` 最近的那个节点（非 `A` 本身）** 就是 `A` 的 Intermediate Post-Dominator，简称 **IPDOM**。

之前我们介绍的案例就是按照 **IPDOM** 的观念进行调度的，但是 IPDOM 并不一定是解决 Thread Divergence 的最优重聚点，看如下示例。

#### ① Thread frontier

![thread-frontier-example](assets/thread-frontier-example.webp)

在这一指令流中，总共有 7 种可能存在的不同路径，假设每一个 Basic Block 需要一拍的执行时间，那么**该指令流的最短执行时间为所有分支线程的最长执行时间**，即 `T3` 的 7 拍。

如果严格保证所有线程分支在 **IPDOM** 处汇聚，则会出现下左图所示的情况，**总共需要 12 拍才能完成执行**。

![frontier-reconvergent-point](assets/frontier-reconvergent-point.webp)

但是很容易从这张图种挖掘一些可优化的空间：

- 例如 `T4~T6` 的 `B3` 可以前移至第 4 拍，与 `T0~T3` 一同执行。
- 进而，`T4~T6` 的 `B4`, `B5` 以及 `退出` 可以依次迁移
- `T3` 的 `B5` 也可以前移至上一拍。

这样，我们依旧保证了：**同一拍同一 Warp 的不同 Thread 执行的始终是同一指令**。

为什么能做到这种优化呢？因为我们**提前完成了部分线程在局部重聚点的重聚**，进而提前执行了部分后续指令。

对于这一指令流，无论是哪一个 Block，其 IPDOM 都是 `退出`。如果我们严格按照 **IPDOM** 的规则进行调度，则会像作图一样；但是如果我们允许部分线程在**局部重聚点**提前重聚，例如 `B3` 完成了 `T1-T6` 的重聚、`B4` 完成了 `T1, T3, T4, T6` 的重聚...，这样就有可能**节省部分执行周期**。

> 当然，这在硬件实现和编译器实现上也是需要做更多改变的，这里不再展开。

#### ② Reorginize Threads

如下图，这一次，我们不再在同一个 Warp 内部寻找可优化的空间。因为同一个 Thread Block 的不同 Warp 往往也是执行的相同的指令序列，因此我们在更多的 Warp、**也就是更大数量的线程范围内**，内寻找**可以同时执行的活跃线程**。例如下图中的：

- W0 的线程 `T0, T1` 和 W1 的线程 `T6, T7` **同步执行 True 分支**；
- W0 的线程 `T2, T3` 和 W1 的线程 `T4, T5` **同步执行 False 分支**。

![inter-warp-reorginization](assets/inter-warp-reorginization.webp)

当然，这种策略违反了我们之前建立的：“**同一周期、同一个 Sub-Core 只有一个 Warp 执行**”的观念，因此这在硬件设计和控制复杂度上会带来更大的挑战，这里不再展开。