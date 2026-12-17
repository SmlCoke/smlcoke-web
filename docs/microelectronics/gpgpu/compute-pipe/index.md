# GPGPU 运算单元架构

## I. Overview

我们再次回到 GPGPU **层级架构视角**。

事实上，GPGPU 中的运算单元，大多位于指令流水线的后段，我们以较新的 SM/Sub-Core 为例：

Sub-core 发射出去的 Warp 指令，会按指令类型路由到以下某一类独立 Pipe：

1. **常规矢量计算管线**：FP32 Pipe、INT32 Pipe、FP64 Pipe、SFU Pipe。
2. **Tensor Core**：粗粒度矩阵乘加单元（如每个 Sub-core 配备 1 个）。它**不对应单个 Thread**，而是由整个 Warp 协同输入数据并完成一个 Matrix Tile 的运算。
3. **LD/ST Pipe**：每个 Sub-core 通常只有 4~8 个 LD/ST 单元。它接收**整条 Warp 的访存请求**，连同 SM 级的 MIO 一起完成 Memory Coalescing，将 Warp 中各个线程地址合并成最少的 Cache Line 事务。

俗称的 **SP** 或 **CUDA Core**，在微架构本质上仅仅是 **1 个标量算术流水线数据通路**——在现代 NVIDIA 架构中通常专指 **1 个 32-bit 浮点乘加器**。它**没有**独立的 I-Cache、**没有**私有的 RF、**没有**独立的 LSU、**没有** PC 和控制译码逻辑。它只包含组合逻辑运算器及流水线级寄存器。

## II. GPGPU 运算单元

- **FP32 Pipe**：
    1. **32-bit** 浮点运算单元
    2. **运算类型**：支持 **ADD, SUB, MUL 以及 FMA(Fused-Multiply-Add, `a*b+c`)** 等操作。
    3. **应用场景**：传统科学计算、3D 图形处理、通用标量逻辑
- **INT32 Pipe**：
    1. 整数加减乘、按位逻辑运算（AND/OR/XOR/移位）、比较、整数寻址计算
    2. **应用场景**：循环控制、数组索引与内存地址偏移计算
- **FP64 Pipe**：
    1. **双精度**基础运算与 **FMA (a×b+c)**
    2. **应用场景**：科学计算、高精度数值仿真（CFD、有限元、气象模拟）
- **Tensor Core**：
    1. **支持精度**：FP64、TF32、FP16、BF16、FP8（E4M3/E5M2）、FP4、INT8、INT4
    2. **运算类型**：矩阵乘加（$D=AB+C$）、结构化稀疏的矩阵运算
    3. **应用场景**：深度学习训练与推理、大模型训练与推理、HPC 稠密线性代数
- **SFU**：
    1. **支持精度**：主要针对 FP32
    2. **运算类型**：$x/y$, $1/x$, $\sqrt{x}$, $\frac{1}{\sqrt{x}}$, $x^y$, $e^{x}$, $\log(x)$, $\sin(x)$, $\cos(x)$ 等
    3. **应用场景**：图形光照与坐标变换、激活函数
- **RT Core (Ray Tracing Core)**：BVH（层次包围盒）遍历与光线-三角形求交测试（非通用算术单元），应用于实时光线追踪渲染、空间碰撞检测。

值得一提的是这里的 SFU，超越函数的计算通常是通过**查表 + 插值**的方式实现的，而不是通过传统的迭代算法。GPGPU 同样可以利用**数学库和 CUDA Core 进行超越函数计算**，但效率会低很多。SFU 的存在是最开始为了**加速图形渲染中的几何计算**，运算速度快，不占用 FP32 Unit，但是**数值精度相对较低**。

## III. Iteration of GPGPU Computing Architecture

### 3.1 Fermi

Fermi 架构：

![fermi](assets/fermi.webp)

对于每个 SM：

- **2 个 Warp Scheduler**，每个 Scheduler 对应一个 Dispatch Unit，均可以**独立发射一条指令**。
- 128 KB RF, 64 KB L1 D-Cache / KB Shared Memory
- 32 CUDA Cores, 4 SFUs
- 16 LDST Units

### 3.2 Kepler

![kepler](assets/kepler.webp)

对于每个 SM：

- **4 个 Warp Scheduler**，每个 Scheduler 对应 **2 个 Dispatch Unit**。每个 Warp Scheduler 可以**同时发射两条指令**，但是也必须审查能否同时发射，类似 CPU 的 Multi-Issue。这里增加了一些**控制逻辑复杂度**。
- 256 KB RF, 64 KB L1/Shm
- 196 CUDA Cores, 32 FP64 Units, 32 SFUs
- 32 LDST Units

### 3.3 Volta

![volta](assets/volta.webp)

每个 SM 分为 **4 个 Sub-Core**，共享 128 KB L1/Shm。划分 Sub-Core 运算资源管理更加独立，不容易像 Kepler 那样出现**资源竞争**。每个 Sub-Core：

- 1 个 Warp Scheduler, 1 个 Dispatch Unit。因此每个 Sub-Core 每个周期只能发射一条指令。但是**每个 SM 同一时间可以发射最多 4 条指令**。
- 64 KB RF
- 16 INT32 Cores, 16 FP32 Cores, 8 FP64 Units, 4 SFUs, 2 Tensor Cores
- 8 LDST Units