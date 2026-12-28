# Multiprocessors and Thread-Level Parallelism

## I. Introduction

### 1.1 Flynn's Taxonomy

我们已经讨论了 Flynn 分类法中的这些计算架构：

- **SISD**。典型就是单核 CPU 下的 Cache Hierarchy，以及 **Branch Prediction**、**Software Scheduling**、**Out-of-Order Execution**、**Speculative Execution** 乃至 **Superscalar**、**SMT** 等 **ILP** 技术。
- **SIMD**，典型就是 **Vector Processor** 和 **SIMD Extension** 等 **DLP** 技术。

但是 ILP 收到许多因素限制：例如 RAW 真数据依赖、控制依赖、访存带宽、动态调度硬件的面积、功耗与时序开销等；DLP **摊薄**了取指和发射开销，但是受限于**算法的数据并行特性**、**访存模式**等因素。

而 Multiprocessor 所属的 **MIMD** 架构则是另一种并行层次：**TLP, Thread-Level Parallelism**。它的基本思想是通过多个独立控制流（**多核/多处理器**）来并行执行，从而提高计算性能。

这里首先还是要明确一下 **Core** 以及 **TLP** 以及之前介绍的 **SMT(Simultaneous Multi-Threading)** 的区别：

| 硬件资源 | 单线程 Core | 2-way SMT Core | 两个独立 Core |
|---|---|---|---|
| Architectural PC | 1 套 | 2 套 | 2 套 |
| 体系结构 RF **上下文** | 1 套 | 2 套 | 2 套 |
| 体系结构 RF | 1 套 | 1 套 | 2 套 |
| 取指/解码资源 | 独占 | 通常**共享** | **各自独立** |
| 发射/执行资源 | 独占 | 通常**共享** | **各自独立** |
| L1 Cache | 独占 | 通常**共享** | **通常各自独立** |
| LLC | 视实现而定 | 视实现而定 | 可以共享 |
| 同时执行多个线程 | 否 | 是 | 是 |

SMT 主要利用一个 Core 内部尚未被充分利用的执行资源。Multicore 则通过**复制相对完整的处理器核心**，增加系统的计算资源。

> 当然，两者可以同时存在。例如 Intel Core™ i9-13900HX 有 8 个 P-Cores 和 16 个 E-Cores，而每个 P-Core 支持 2-way SMT，因此总共有 24 个物理核，8 × 2 + 16 × 1 = 32 个逻辑核。

### 1.2 Multiprocessor

#### 1.2.1 Concept of Multiprocessor

本文研究的 **"Multiprocessor"** 限定于：

1. **由单个 OS 管理**
2. **统一的物理内存地址空间**，即 Shared Address Space，所有处理器核**共享同一套全局物理地址编址**，一条物理地址**在所有处理器核中都指向同一个物理内存位置**。

首先，我们需要先明白这里的 Multiprocessor 中 "processor" 的含义。

在不同的语境下，Processor 可能指代不同的概念：

| 术语 | 含义 |
|---|---|
| CPU Package | 一颗物理**封装的处理器** |
| Die | 封装内部的一块**裸片** |
| Core | 一个相对独立的**处理器核心** |
| Logical Processor | 操作系统可见的**逻辑处理器** |

而在本文探讨的、满足“单 OS”和“统一物理内存地址空间”的 "Multiprocessor" 领域内：

"Processor" 是一个**架构/逻辑概念**，而**不是物理封装概念**。本质上它指的就是**能独立取指、译码、执行的“核心（Core）”**。只要系统满足“单 OS + 共享物理地址空间”，**无论这些核怎么封装**，整个系统都是一个 Multiprocessor。

!!! Note "术语演化"
    之所以术语听起来让人迷惑，是**芯片工艺演进的历史遗留**：
            
    1. **早期时代（1980s–2000 初）**：受限于晶体管密度，**1 个插槽（Socket） = 1 颗封装芯片（Package/Chip） = 1 块硅片（Die） = 1 个核心（Core）**。那时候说“4 处理器（4-Processor）系统”，物理上就是主板上插了 4 颗单核 CPU 芯片。
    2. **多核时代（2005 以后）**：单核遇到功耗墙，我们把多个 Core 塞进同一块硅片（Monolithic Die），叫做 **CMP（Chip Multiprocessor，片上多处理器）**，俗称 **Multicore**。
    3. **Chiplet 时代（2017 至今）**：受限于光罩极限（Reticle Limit）和良率，一颗 CPU 封装里又拆成了多个 Die（比如 AMD EPYC 的多个 CCD + IOD，或者 Intel 的多 Tile 封装）。

因此，我们可以对 Processor 做一个**更精确的映射**：具有**独立指令流**、**独立架构状态（寄存器组）**、通常带有**私有 L1/L2 Cache**、且被 **OS 视为一个可调度计算单元**的 **Core**。

例如，

- 无论是：**1 颗 8 核芯片**
- 还是：1 颗由 **2 个 4 核 Die** 拼起来的 Chiplet 芯片
- 又或者：主板上插了 **2 颗 4 核芯片**

在 **OS** 眼里都是 **8 个 Processor** 构成的 **Multiprocessor**。

!!! Attention "关于多路服务器的 Multiprocessor&quot; 概念"
    多路服务器同样可以满足“**单 OS + 统一物理内存地址空间**”的条件，从而成为本文我们探讨的 "Multiprocessor"。

    例如，可能是一个双路（2-Socket）服务器上插了两颗 Intel Xeon 芯片，我们看硬件和 OS 是如何将这个系统组织成一个 Multiprocessor 的：

    - **硬件互联**：主板上有**专用的高速一致性互联通道**把**两个 Socket** 连起来（Intel 叫 UPI，AMD 叫 xGMI / Infinity Fabric）。
    - **统一物理地址空间**：例如 Socket 0 旁边有一个 256 GB 内存条，Socket 1 旁边有一个 256 GB 内存条。两个 Socket 的内存条**对外呈现为一个统一的物理地址空间 `0x0000_0000_0000 ~ 0x008F_FFFF_FFFF`。
        - 它们**可以是 NUMA 的**。NUMA/UMA 不是 Multiprocessor 层次的概念，它们是**Memory Architecture** 的概念。NUMA/UMA 只影响访问延迟和带宽，而不影响 Multiprocessor 的定义。
        - 例如当 Socket 0 上的某个核执行 Load 0x0040_0000_1000 时，它的片上互联/Home Agent 一查路由表，**发现地址归 Socket 1 管**，就会硬件自动通过 **UPI/xGMI** 把请求发给 Socket 1，维护好缓存一致性并把数据拿回来——不需要软件主动管理，就是**一条普通的 Load 指令**。
    - **单 OS**：整台双路服务器**只启动 1 个 Linux 内核**实例。这个 Linux 内核通过 ACPI 表识别出：“我手下有 **128 个 CPU 核心**、512 GB **统一物理内存**，分布在 **2 个 NUMA Node** 上”。OS 的调度器可以把**任意线程自由调度**到 Socket 0 或 Socket 1 的任意核上运行。

    但是这里的<span style="color: red;">双路/四路服务器有一个条件</span>：插进各个 Socket 的 CPU 芯片必须是**同一型号（SKU）**——**保证指令集、微架构、Cache 组织、互联协议**等完全一致。否则 OS 就无法把它们当作一个统一的 Multiprocessor 来管理。

    当然，事实上也广泛**存在能够运行多个 OS 的异构 ISA 系统**，但是此类系统**不属于**本文我们探讨的单 OS Multiprocessor 范畴。

总结一下，Multiprocessor 在物理封装上存在如下多样的可能性：

- Single chip, Multi-core（单芯片多核）
- Single chip, Multi-die, Multi-core（单芯片多裸片多核）
- Multi-chip, Multi-core（多芯片多核）

只要系统满足前面讨论的“**单 OS+统一物理内存地址空间**”特征，两种系统都属于本章研究的 Multiprocessor。

!!! Note "典型的非 Multiprocessor"
    如果有两台独立的服务器（机架上的节点 A 和节点 B），用以太网或 InfiniBand 连起来。节点 A 运行 Linux OS，节点 B 运行另一个 Linux OS；两台机器的物理地址都**各自从 0x0 开始独立编址**。节点 A 无法用一条 Load 指令直接读节点 B 的内存，必须通过网卡显式发消息（Message Passing）。这就变成了所谓的 **Cluster / Multicomputer**，不再是 Multiprocessor。

---

#### 1.2.2 Feature 1: Single OS

**由单个 OS 管理意味着什么**？以一个拥有四个 Core 的 Multiprocessor 系统为例，OS 可以统一管理：

- 所有 Core 的任务调度。
- 整个系统的物理内存。
- 进程和线程的创建与销毁。
- 外设、中断以及 I/O 资源。
- 线程迁移与负载均衡。

例如，某个软件线程在一段时间内由 Core 0 执行，**发生上下文切换**后，可以被操作系统**重新调度到 Core 2** 执行。

这一点也会引入缓存一致性问题。

假设：

1. Thread A 在 Core 0 上修改了变量 X。
2. 新值仅存在于 Core 0 的 Write-back Cache 中。
3. 操作系统将 Thread A 迁移至 Core 2。
4. Thread A 再次读取 X。

如果 Core 2 直接从尚未更新的 DRAM 中读取数据，就可能**得到错误结果**。

因此，**Cache Coherence 甚至对于只有一个软件线程、但允许该线程跨 Core 迁移的系统也具有重要意义**。

#### 1.2.3 Feature 2: Shared Address Space

典型特征：

1. **同一个物理地址**（Physical Address, PA）在所有 Core 中都**指向相同的内存位置**。
2. 各个 Core 可以通过普通的 Load/Store 指令访问共同的物理内存资源。

事实上，只要是**单个通用 OS** 管理的系统，就**必然要求**“统一物理内存地址空间”。

**Shared Address Space**，本质就是**统一物理内存地址空间**。它的优势在于：所有处理器核**共享同一套全局物理地址编址**，任何核都能通过地址直接“点名”访问系统中的任何一块共享内存。

后面提到的 Communication Model 中的 "**Shared Memory**" 就是建立在统一物理内存地址空间上的隐式通信模式。

---

#### 1.2.4 Software Model

Multiprocessor 存在两种典型的软件模型：

1. **Parallel Processing（并行处理）**
    - **概念**：多个紧密耦合的线程（Coupled threads）协同完成**同一个任务**
    - **典型应用**：多线程 GEMM、OpenMP 并行计算、多线程图像处理、并行科学计算。
    - **特点**：其主要目标是缩短单个任务的完成时间，即**降低 Latency**。但是不同线程之间通常存在**数据共享、通信与同步**需求。
2. **Request-Level Parallelism（RLP，请求级并行）**
    - **概念**：多个**相对独立的进程/任务**同时运行
    - **典型应用**：
        - 操作系统同时运行浏览器、编译器、音乐播放器等程序。
        - Web Server 同时处理多个 HTTP 请求。
        - 数据库同时处理多个 SQL 查询。 
    - **特点**：其主要目标通常是提高单位时间内完成的请求数量，即**提高 Throughput**。

这两种程序类型并非对立，即并不是说一个 Multiprocessor 被设计为只能处理 Parallel Processing 程序或者说只能处理 Request-Level Processing 程序。Multiprocessor 既可以运行 Parallel Processing 程序，也可以运行 Request-Level Parallelism (RLP) 程序，**而且可以在同一时刻混合运行这两类程序**。

> 例如：物理上可以同时混跑：在一台 64 核服务器上，你完全可以同时把 0–31 号核心绑给一个并行计算任务（Parallel Processing），把 32–63 号核心绑给一个微服务网关（RLP），甚至不做绑核让操作系统自由时间片轮转混跑。
> 更常见的场景是：“**外层 RLP + 内层 Parallel Processing**”的嵌套结构。例如与大模型推理服务：
> 
> - **外层（RLP）**：成千上万个用户的 Prompt 请求同时到达服务器，系统通过多实例或调度队列并行接收、分发这些互不干扰的请求。
> - **内层（Parallel Processing）**：在处理单个或一组请求时，底层计算（如 GEMM 矩阵乘法、Attention 计算）被拆分为成千上万个线程，在**多核 CPU 或 GPU** 的 SM（流式多处理器）上以 DLP 和 TLP 的方式协同完成。

---

#### 1.2.5 Commnunication Model

按照处理器之间的通信模型，可以将并行计算系统划分为两大类。

- Shared Memory
- Message Passing

这是理解多处理器体系结构的第一个重要分类维度。

##### Shared Memory

Shared Memory 建立**在统一物理内存地址空间**的基础上。

Shared Memory 模型下，核间通信是隐式的，直接通过普通的 `Load` / `Store` 指令**读写共享地址空间即可完成数据交换**。编程模型友好，但硬件设计复杂度极高（需要**硬件维护一致性域**）。

例如，

1. Core 0 将数据写入共享变量 `x`。
2. Core 0 设置标志位。
3. Core 1 观察到标志位发生变化。
4. Core 1 读取共享变量 `x`。


软件不需要显**式指定数据经过哪条物理链路传输**，也不需要指定数据究竟来自 DRAM、LLC，还是另一个 Core 的私有 Cache。

这些复杂性由底层存储系统承担。

此外，Shared Memory 说的是**逻辑上的地址空间共享**，而**不是物理上必须只有一块集中式内存**！这就引出了：

- **SMP（对称式共享存储器）** 和 **DSM（分布式共享存储器）**，它们**都属于 Shared Memory 架构**。
- **UMA**（统一内存访问）和 **NUMA**（非统一内存访问）。

##### Message Passing

Message Passing 是与 Shared Memory **相对的另一种通信范式**：通常对应**没有**统一物理地址空间的系统（每个节点**只有私有物理地址空间**）。

这种模式下，各个处理单元通过**显式发送和接收消息**交换数据。例如多机集群里的 MPI，或者通过以太网/InfiniBand 网卡通信。

案例：**MPI 编程模型**下，Rank 0 发送消息给 Rank 1。

- Rank 0: `MPI_Send(&data, 1, MPI_INT, 1, 0, MPI_COMM_WORLD);`
- Rank 1: `MPI_Recv(&data, 1, MPI_INT, 0, 0, MPI_COMM_WORLD, MPI_STATUS_IGNORE);`

底层可能采用**网络协议、DMA、RDMA 等技术**完成实际的数据传输。

在本章节中，我们重点探讨 **Shared Memory** 架构下的 Multiprocessor 系统。

---

### 1.3 Shared-Memory Multiprocessor 的硬件存储架构

确定采用 Shared Memory 通信模型之后，接下来需要解决的问题是：多个处理器应该**如何在物理上组织、连接和访问这些共享存储资源**？

有两种典型架构：

- **SMP**: Symmetric Multiprocessor，**对称多处理器**，并且是“**对称共享存储器**”
- **DSM**: Distributed Shared Memory（**分布式共享存储器**）

同时引出了两个描述存储访问特性的概念。

- **UMA**: Uniform Memory Access，**统一内存访问**
- **NUMA**: Non-Uniform Memory Access，**非统一内存访问**

#### 1.3.1 SMP 与 UMA

典型结构示意图如下：

![Symmetric Multiprocessor](./assets/smp-architecture.d2){width="100%"}

经典 SMP 模型中：

- 每个 Processor 拥有**自己的计算资源**。
- 每个 Processor 可以拥有**一级或多级 Private Cache**。
- 所有 Processor **共享底层存储资源**。
- 所有 Processor 对**主存具有基本对称的访问路径**。

这里的 Shared Cache 可以理解为某一级共享 Cache，例如 LLC。

连接多个 Core 的 Interconnect 可以采用：Shared Bus、Crossbar、Ring、Mesh 或者其他 NoC 结构

经典的小规模 SMP 经常使用共享总线，这也是后面学习 Snooping Protocol 时非常重要的硬件背景。

上述这种**对称共享存储器**的 SMP 架构，就属于 **UMA (Uniform Memory Access) 架构**——其含义是，在排除 Cache Hit/Miss、动态竞争、排队等因素后，各个**处理器对主存具有基本相同的访问代价**。

UMA 描述的是系统主存的**拓扑访问特性**，不保证每一个 processor 的每条 `Load` 指令的执行时间完全一致。

SMP 架构的优势是**硬件设计简单**，缺点是因为如下等因素导致的**扩展性差**：

1. **Memory Bandwidth**：假设每个 Core 平均需要从 DRAM 获得 $b$ 的带宽，则总需求为 $B_{\text{smp}}=Nb$。当这个值超过共享主存的最大带宽时，**主存将逐渐成为性能瓶颈**。
2. **Interconnection Contention**：多个 Core 同时发起访存请求，需要通过**共享的互连资源**。
3. **Cache Coherence Traffic**：假如每一次需要获取写权限的请求**都必须广播给其余所有 Core**，那么随着 Core 数量增加，每个请求需要被更多 Cache Controller 观察和处理。这会**给共享互连、Cache Tag 查询端口以及一致性控制器**带来较大压力。

既然集中式的 Memory Controller 和主存带宽成为瓶颈，那么能否在扩展 Processor 数量的同时，也扩展 Memory Controller 和主存的数量，并将其分布到不同处理器附近？这就引出了 **Distributed Shared Memory (DSM)** 架构。

#### 1.3.2 DSM 与 NUMA

下图是一个 DSM 架构，一个由**多个 Multicore MP** 构成的系统，每个节点连接**自己的 Memory 和 I/O**，各个节点通过 **Interconnection Network** 相连

![dsm-architecture](assets/dsm-architecture-balanced.d2){layout="tala", width="100%"}

每个节点都拥有：

- 一个或多个 Processor。
- 自己的 Cache Hierarchy。
- **自己的 Memory Controller**。
- **自己连接的物理内存**。
- 通往**其他节点的 Interconnect Interface**。

如此一来，随着 Node 数量增加，系统的总内存容量和潜在总内存带宽也会随之增加。但与此同时，不同节点之间的访存路径开始出现差异。

Distributed 也并不意味不再属于 "Shared Memory"，只是在 Shared Memory 的基础上引入了 Local Memory 和 Remote Memory 的概念。每个节点的处理器访问本地内存的延迟和带宽**通常优于访问远程节点的内存**。

我们用一个案例来解读某个 processor 是如何访问 Remote Memory 中的一个数据的。观察如下 Remote Memory Access 的时序图：

```mermaid
sequenceDiagram
    participant C as Core 0
    participant L as Node 0 Cache
    participant R as Node 0 Router
    participant H as Node 1 Home Agent
    participant M as Node 1 DRAM

    C->>L: Load X
    L->>L: Cache Miss
    L->>R: Read Request
    R->>R: Address Decoding
    R->>H: Remote Read Request
    H->>H: Coherence Check
    H->>M: Memory Read
    M-->>H: Cache Line Data
    H-->>R: Data Response
    R-->>L: Cache Line Fill
    L-->>C: Load Result
```

1. **Step 1**：Core 0 内部的 LSU 通过 AGU 计算有效地址，MMU/TLB 完成虚拟地址到物理地址的转换。
2. **Step 2**：Core 0 依次查询 Private Cache Hierarhcy，已经拥有有效的 Cache Line，普通读取可能直接在本地完成。
3. **Step 3**：如果 Cache Miss，存储系统根据物理地址**判断对应的 Home Node**。
4. **Step 4**：如果目标是另一个节点，请求会被编码为互连协议事务，发送至对应的 Home Node。该事务可能包含：Physcial Address, Requester ID, Transaction ID, Request OpCode 等。
5. **Step 5**：在具备硬件一致性的 DSM 中，**目标 Node Home Agent** 需要判断：是否有其他 Cache 持有该 Cache Line？其 Cahce Line 是否是 `Modified`？能否直接授予请求者相应的访问权限？
6. **Step 6**：如果 **Home Node Home Agent** 授予请求者访问权限，则会将数据返回给请求者，并在必要时更新其他节点的 Cache 状态。需要注意：
    - 返回数据可能来自 Home Node 的 Cache Hierarchy，也可能来自其 DRAM
    - **Home Node 与最新数据所在的节点可能并不相同**

可以发现，访问 Remote Memory 的延迟通常**远高于** Local Memory，这就是 **NUMA (Non-Uniform Memory Access)** 架构。

这里有一张更详细的架构图：

![Detailed 4-Socket ccNUMA DSM Architecture](assets/dsm-architecture-detailed.svg){ style="width: 100%; max-width: 100%;" }

#### Summary

这里我们终于能够给出 UMA, NUMA, SMP, DSM 的清晰定义和关系。

- **UMA**: 在 UMA 架构中，系统内的所有 CPU Cores 通过**统一的系统总线、交叉开关或共享内存控制器**，共同访问**同一块集中的物理主存**。
- **NUMA**: 在 NUMA 架构中，整个物理主存被划分为**多个独立的内存节点（NUMA Nodes）**，每个处理器（或处理器内的特定 Core Complex/Die）**直接连接**并管理自己的 Local Memory；同时，不同处理器/节点之间通过**高速互连总线**（如 Intel UPI、AMD Infinity Fabric）相连，允许处理器**跨节点访问其他节点的 Remote Memory**。

> 注：NUMA 系统还可以按照是否由硬件维护跨节点缓存一致性进一步分类。
>
> - ccNUMA: Cache-Coherent NUMA，**硬件维护**跨节点缓存一致性。
> - nccNUMA: Non-Cache-Coherent NUMA，不提供完整的跨节点硬件缓存一致性，**软件（操作系统、编译器或应用程序）必须主动介入并管理数据的一致性**。

以及两种 Shared Memory Multiprocessor 架构：

- **SMP**: 一种多个**同构处理器核心**（或独立处理器芯片）通过统一的系统总线、交叉开关或片上互连网络，平等地**共享同一块集中式物理主存和所有 I/O 设备**，并由**单一操作系统内核实例**统一调度管理的 Multiprocessor 架构。
- **DSM**: 一种在物理硬件上将**内存分布式**地部署在各个独立的处理器节点中，但通过硬件互连网络或系统软件层，将所有节点的物理内存映射为一**个全局统一的共享虚拟/物理地址空间**的 Multiprocessor 架构。

**缓存一致性**方面：

- **SMP**：由于主存带宽限制，**处理器数量较少**，所有处理器通常通过**共享总线或环形/网状片上互连连接**，多核缓存一致性普遍采用硬件**监听协议（Snooping Protocol，如 MESI）**高效维护。
- **DSM**：由于节点规模大，**广播式的总线侦听会导致网络风暴**，现代硬件 DSM（即 ccNUMA 系统）通常采用**目录协议（Directory Protocol）**，在内存中记录每个缓存行的共享状态与所在节点位置，按需**点对点维护缓存一致性**。

因此，总结两种 Shared-Memory Multiprocessor 架构：

| 维度 | SMP (Symmetric Multiprocessors) 对称多处理器 | DSM (Distributed Shared Memory) 分布式共享存储器 |
| :--- | :--- | :--- |
| **内存地址空间** | 统一的物理地址空间 | 统一的物理地址空间 |
| **内存物理分布** | 集中式共享单一主存 | 物理上分散在各个计算节点本地，但**逻辑上仍统一编址** |
| **访存延迟特征** | **UMA**，所有核访问任意内存地址的延迟一致 | **NUMA** ，访问本地内存快，访问远端节点内存慢 |
| **典型规模** | 核心数较少 | 可扩展至更多核心/多插槽节点 |
| **互联结构** | 总线、交叉开关或共享 LLC | 直接交换网络（Switched）或多跳互联网络（Multi-hop，如 Mesh / Torus） |
| **典型瓶颈** | 共享总线/共享主存带宽成为扩展瓶颈 | 远端通信延迟高、跨节点一致性开销大 |
| **天然对应协议** | **Snoopy（监听式）协议**（依赖广播能力） | **Directory（目录式）协议**（避免全网广播） |

本章节中，我们重点研究 SMP 架构下的 Multiprocessor 系统。

---

### 1.4 From Multiprocessor to Warehouse-Scale Computer

| 系统 | 典型组织形式 | 典型应用 |
|---|---|---|
| Multiprocessor | 多个处理器共享系统资源 | PC、工作站、服务器 |
| Multicomputer | 多个计算节点通过互连网络连接 | 科学计算、超级计算 |
| Cluster | 多台计算机通过网络协作 | 高性能计算、云计算 |
| Warehouse-Scale Computer | 大规模服务器及其配套基础设施 | 数据中心、互联网服务 |

这些分类也存在一定重叠。例如，一个超级计算机可以由**大量计算节点**构成，每一个计算节点内部又是一个共享内存多处理器系统（Multiprocessor）。

---

### 1.5 Performnce Challenges using Multiprocessor

《量化方法》最核心的精神就是**用数字说话**：

#### Challenge 1: Insufficient Parallelism

**案例问题**：有 $N = 100$ 个核，想要获得 $80\times$ 的加速比，程序中最多允许有多少比例是串行代码？

**推导**：

设可并行部分比例为 $f$，则不可并行的串行部分比例为 $(1 - f)$。根据 Amdahl's Law：

$$S = \frac{1}{(1 - f) + \frac{f}{N}}$$

代入 $N = 100, S = 80$：

$$\frac{1}{80} = 0.0125 = (1 - f) + \frac{f}{100} = 1 - 0.99f$$

$$0.99f = 0.9875 \implies f \approx 0.99747 \implies (1 - f) \approx 0.00253 \approx \mathbf{0.25\%}$$

**架构启示**：哪怕只有 **0.25%** 的代码是串行的（比如锁竞争、主核串行调度、数据预处理），100 个核也只能跑出 80 倍加速。

#### Challenge 2: Long-Latency Remote Communication

**案例问题**：处理器主频 $3.3\text{ GHz}$，理想基础 $\text{CPI} = 0.5$（假设本地访存全部 Hit），一次远端通信（Remote Communication）耗时 $200\text{ ns}$。对比“无远程通信”与“仅有 **0.2%** 的指令触发远程通信”的性能差异。

**量化推导**：

先把 $200\text{ ns}$ 换算成时钟周期数：

$$\text{Remote Penalty} = 200\text{ ns} \times 3.3\text{ GHz} = 660\text{ cycles}$$

计算包含 $0.2\%$ 远程通信后的新 CPI：

$$\text{CPI}_{\text{new}} = \text{CPI}_{\text{base}} + 0.2\% \times \text{Remote Penalty} = 0.5 + 0.002 \times 660 = 0.5 + 1.32 = 1.82$$

性能下降倍数：

$$\text{Slowdown} = \frac{1.82}{0.5} = 3.64\times$$
  
**架构启示**：仅仅 **千分之二（0.2%）** 的指令需要跨节点/远程通信，整个系统的性能就直接暴跌 **3 倍以上**！因为现代 CPU 主频极高、基础 CPI 极低（利用 Superscalar 架构），几百个周期的远程延迟摊到每条指令上也是毁灭性的。

#### Challenge 3: Cache Coherence

这三个挑战之间其实有一条严密的**因果链**：

1. 为了克服**远程通信长延迟**，我们绝不能每次读共享数据都去访问远端内存，必须利用**局部性**，把共享数据缓存到每个核自己的 **Private Cache** 中。
2. 一旦允许多个核的私有 Cache 同时缓存同一份共享数据，就会立刻产生一个新问题：**核 A 修改了自己 Cache 中的副本，核 B 的 Cache 里还留着旧值怎么办？**
3. 这就引出了**Cache Coherence**的问题——既要享受私有 Cache 带来的低延迟，又要维持共享存储语义的正确性。

---

接下来，我们正式进入 Multiprocessor 章节内容的学习，这包括：

- **Cache Coherence**：**Important!** 研究多个处理器对**同一个存储位置的访问如何协调**。包含 Snooping Protocol、Directory Protocol 等多种协议。核心问题包括：
    - 写入何时传播至其他处理器？
    - 同一地址的多个写入是否具有统一的顺序？
    - 哪个 Cache 拥有最新的数据？
    - 哪个 Cache 可以修改数据？
    - 如何让旧副本失效？
- **Synchronization**：研究多个线程如何协调执行进度和对共享资源的访问。
- **Memory Consistency**：研究多个处理器对不同存储位置的访存操作，可以**按照什么顺序被其他处理器观察到**。这与之前学习的 OoO Execution、Store Buffer、Speculative Execution 等技术密切相关。

重中之重的就是 Cache Coherence。后续学习中要时刻注意：

| 层面 | 需要回答的问题 |
|---|---|
| Address Space | 哪些处理器能够寻址这块内存？ |
| Physical Organization | 这块内存实际连接在哪个节点？ |
| Cache Coherence | 最新的数据在哪里，谁有权修改它？ |
| Memory Consistency | 各个访存操作可以按照什么顺序被观察到？ |
| Synchronization | 如何保证多个执行主体正确协作？ |

---

## II. Cache Coherence

这部分会包含三个层面的内容：

- **体系结构层面**：为什么需要 Cache Coherence？究竟什么样的系统才满足 Cache Coherence？
- **协议设计层面**：如何通过 Invalidation、Update 等机制维护多个缓存副本之间的一致性？
- **微架构实现层面**：如何利用总线、Cache Controller、Tag Array 和有限状态机实现 Snooping Protocol？

这里我们重点研究 **SMP 架构 + Snoopy Protocol** 的 Cache Coherence 问题。

### 2.1 Cache Coherence Problem

在之前的 Memory Hierarchy 章节中，我们已经详细学习过引入 Cache 的好处。

- 利用 Temporal Locality 和 Spatial Locality；
- 降低 Average Memory Access Time。
- 缓解 Processor-Memory Performance Gap。

在 Multiprocessor 中，引入 Private Cache 还具有另外两个非常重要的作用：

1. **降低共享存储系统的带宽压力**：避免每次访问共享数据都去访问远端内存，使得请求带宽从 $Nb$ 降低至 $Nbm$，其中 $m$ 为 miss rate。
2. **降低共享资源的竞争**：processor 在访问主存时，互相之间还会竞争：System Bus、Memory Controller、DRAM Channel 等资源。Private Cache 可以将大量访问限制在 Core 本地，从而**减少仲裁、排队和互连竞争**。

但是，引入 Private Cache 的同时，也引入了一个单处理器系统中相对不突出的新问题：同一个物理存储位置的数据，可能**同时存在于多个**能够独立响应处理器访问请求的 **Cache** 中。

我们考虑如下例子：

系统包含：Processor A、Processor B、Private Cache A、Private Cache B、Shared Main Memory，并且均采用 **Write-through** 策略。

访存时序表格：

| Time | Event | Cache A | Cache B | Memory |
|---:|---|---:|---:|---:|
| 0 | Initial | — | — | 1 |
| 1 | A reads X | 1 | — | 1 |
| 2 | B reads X | 1 | 1 | 1 |
| 3 | A stores 0 into X | 0 | **1** | 0 |
| 4 | B reads X | 0 | **1** | 0 |

1. **Time 0**：Processor A 和 Processor B 的 Cache 都没有 X 的副本，主存中 X 的值为 1。
2. **Time 1**：Processor A 执行 `Load X` 发生 Cache miss，从主存中读取 X 的值 1，并将其缓存到 Cache A 中。
3. **Time 2**：Processor B 执行 `Load X` 也发生 Cache miss，从主存中读取 X 的值 1，并将其缓存到 Cache B 中。
4. **Time 3**：Processor A 执行 `Store 0 into X`，将 X 的值更新为 0，由于采用 **Write-through** 策略，修改本地 Cache 的**同时将写请求发送至下层存储系统**。
5. 问题出现在 **Time 4**：如果没有 Cache Coherence 机制，Processor B 执行 `Load X` 时，Cache B 中仍然缓存着旧值 1，而主存中 X 的值已经被更新为 0。**Processor B 将读取到错误的旧值 1**。从 Cache B 的硬件逻辑来看：`Tag` 匹配、`Valid = 1` 有效，这就是一次正常的 Cache hit，但实际上它**读取到的是过期数据**。

**Write-through 策略并不能解决这个问题**：

- **Write Hit** 时的 **Write-back** 和 **Write-through** 策略解决的问题是：本级 Cache 中的数据发生修改后，**何时**将修改传播到**下一级存储系统**？
- Cache Coherence 需要解决的是：一个 Cache 中的数据发生修改后，如何保证其他 Cache **不再错误地使用已经过时**的副本？

这是两个不同维度的问题。

在 Write-back 策略下，这个问题会更**显著**：最新数据只存在于 Cache A 中，如果没有 Replacement，Main Memory 中的数据也仍是旧值。

---

### 2.2 Cache Coherence

Cache Coherence **并不要求任意时刻所有副本的数值都相同且最新**。

它的定义可以理解为：在 Multiprocessor 中，当多个处理器各自拥有独立的私有高速缓存并同时缓存了主存中同一物理地址的数据副本时，系统**确保所有处理器看到的该内存地址的数据视图始终保持一致的机制与属性**。

《量化方法》中如下三个条件来描述 Coherence：

1. **Preservation of Program Order**：同一个 Processor 对某地址执行写操作后，再次读取该地址，**如果中间没有其他写入**，则应当能够读取到自己写入的数据。
    - 形式化理解：$W_{A}(X, 1) \rightarrow R_{A}(X)=1$
    - 即使存在 Store Buffer，也可以通过 Store-to-Load Forwarding 等机制保证这种行为。
2. **Write Propagation**：一个 Processor 对某个地址完成写入后，在没有其他写入的情况下，其他 Processor **最终应当能够观察到这个新值**。
    - 并不要求一次 Store 执行后的下一个物理时钟周期，所有其他 Processor 就必须观察到新值。因为中间可能还存在：Store Buffer, Interconnect Latency, Invalid Request, Invalid Acknowledgement 等因素。
3. **Write Serialization**：对于同一个存储位置，来自不同 Processor 的写入必须能够被排列为一个**所有 Processor 一致认可的顺序**。
    
    例如：

    - Processor A: Store X = 1
    - Processor B: Store X = 2

    这两个操作**并发**发生，OS **可以调度 Processor A 先执行，也可以调度 Processor B 先执行**。但是最终的结果必须是：所有 Processor 都**观察到同一个写入顺序**。不能是：

    - Processor C 先观察到 X = 1，再观察到 X = 2
    - Processor D 先观察到 X = 2，再观察到 X = 1
    
    不过，Write Serialization 也并不要求所有 Processor 都必须观察到每一个中间值。某个 Processor **完全可以只读到最后一次写入的值**。要求的是各处理器观察到的结果与同一个写入顺序相容。

---

### 2.3 Solution

有三种典型的 Cache Coherence 解决方案：

#### 2.3.1 Software Scheme

##### 方案一：不缓存共享数据

最直接的解决方法就是**禁止共享数据进入**各个处理器的 Private Cache。

例如，操作系统将某一段共享物理内存配置为不可缓存的内存区域。此时，针对这段区域的访问不会产生上述多个可独立命中的 Private Cache 副本，它们会**绕过 Cache 直接访问主存**。

优点是硬件不需要为这些副本处理缓存一致性问题。

缺点也非常明显：

- 无法充分利用 Temporal Locality。
- 增加**共享互连流量**。
- 增加下层存储系统的**带宽压力**。
- 共享变量的**访问延迟较大**。

##### 方案二：软件显示维护缓存

通常由 OS 或者驱动自行维护缓存一致性。

例如我们考虑一个经典的 CPU-FPGA 系统，FPGA 自带 DMA 模块。FPGA 上运行神经网络推理加速器，CPU 通过非一致性 DMA 将**输入数据（TX Buffer）传输**到 FPGA 上进行计算，计算完成后再通过 DMA 将**结果写回** CPU 内存（RX Buffer）。

那么启动 DMA 之前，CPU 需要显式完成 **Cache Flush**：

1. CPU 将要传输的数据 `Store` 到 TX Buffer。但是此时可能**有部分数据停留在 Cache 中**，尚未写回主存（Write-back 策略）。
2. 软件主动执行 Cache Flush，将脏数据写至 DDR 中的 TX Buffer。
3. 完成所需的**同步与排序**。
4. 通知 FPGA 发起 **DMA Read**。

在 FPGA 计算完成并且通过 DMA 将结果写回 RX Buffer 后，CPU 需要显式执行 **Cache Invalidate** 才能获取到最新的结果数据：

1. FPGA 将结果写回 RX Buffer。
2. CPU 执行 Cache Invalidate，**使得 RX Buffer 对应的 Cache 行失效**。
3. CPU 再次访问 RX Buffer 时，发生 Cache Miss，不得不从 DDR 中读取数据，此时的数据就是 FPGA 写回的**最新结果**。

这是一种典型的 Software-managed Coherence 思想。虽然不是纯正意义的 "Multiprocessor" 系统，但是软件显式 Cache Coherence 维护机制类似。

这种方法在访问阶段明确、数据所有权容易交接的异构系统中非常有用，但对于**大量线程频繁读写任意共享变量的通用处理器系统，软件管理成本会非常高**。

---

#### 2.3.2 Write-Invalidate Protocol

这是本章节重点研究的实现方案，其基本思想：**当某个 Processor 需要修改共享数据时，先取得该 Cache Block 的独占写权限，使其他 Cache 中对应的副本失效**。

例如，假设初始状态为：

| Cache A | Cache B | Cache C | Memory |
|---|---|---|---|
| X = 10 | X = 10 | X = 10 | X = 10 |

现在 Processor A 需要执行：`X = 20;`

Cache A 通过**互连网络发送 Invalidation Request**。

完成权限获取和写入后，在 Write-back 系统中：

| Cache A | Cache B | Cache C | Memory |
|---|---|---|---|
| X = 20 | Invalid | Invalid | X = 10 |

此后 Processor A 可以继续执行：

- `X=30;`
- `X=40;`
- `X=50;`

只要没有其他处理器重新获取该 Cache Block，也没有发生替换等事件，A 就可以继续在本地修改。

这些**连续写入无需再次发起 Invalidation**。

这是 Write-invalidate **具有较高效率**的重要原因。

此外，Invalidate 在硬件上意味着**只需要修改 Cache 对应的 Metadata**。例如：

- `state_array[set_idx][way] <= INVALID;`

---

#### 2.3.3 Write-Update Protocol

另一种方案是在 Processor 修改数据时，将**新值传播给持有共享副本的其他 Cache**。

例如同样是上面的例子，初始状态：

| Cache A | Cache B | Cache C | Memory |
|---|---|---|---|
| X = 10 | X = 10 | X = 10 | X = 10 |

现在 Processor A 需要执行：`X = 20;`

Cache A 通过**互连网络发送 Update Request**。

Cache B 和 Cache C 直接更新自己的数据副本，仍然能够在本地命中。完成之后：

| Cache A | Cache B | Cache C | Memory |
|---|---|---|---|
| X = 20 | X = 20 | X = 20 | ? |

至于 Main Memory 是否也立即更新，取决于具体协议及其写策略。

Write-update 的主要问题是每一次需要传播的写入都可能**产生额外的数据通信**。

---

本章节中，我们重点探讨如下方案构成的 Multiprocessor 系统：

- **SMP** 架构，处理器数量少，采用共享总线互连。
- **UMA** 内存访问特性
- 所有 Processro 采用 **Write-back** 策略
- **Write-invalidate** 协议维护缓存一致性

这自然引出了 **Snoopy Protocol**。

---

### 2.4 Snoopy Protocol

我们已经确定采用 Write-invalidate 策略，但接下来还有几个实现问题。

- Processor A 如何知道哪些 Cache 存有 X？
- 如何通知这些 Cache 将 X 失效？
- Processor B 读取 X 时，如何知道最新数据在 Memory 还是 Cache A？
- 多个 Processor 同时争夺一个 Cache Block 的写权限怎么办？

**Write-invalidate** 规定了其他副本应该如何处理。而 **Snooping Protocol** 和 **Directory Protocol** 则提供了寻找、通知和协调这些副本的方法。

#### 2.4.1 Snoopy Protocol 的基本思想

以如下 Multiprocessor 系统架构为例。

```mermaid
flowchart TB
    P0["Processor 0"]
    P1["Processor 1"]
    P2["Processor 2"]
    P3["Processor 3"]

    P0 <--> C0["Cache Controller 0"]
    P1 <--> C1["Cache Controller 1"]
    P2 <--> C2["Cache Controller 2"]
    P3 <--> C3["Cache Controller 3"]

    C0 & C1 & C2 & C3 <-->|"Request / Snoop / Response"| B["Shared Bus"]
    B <--> M["Memory Controller + DRAM"]

    style B fill:#fef3c7,stroke:#d97706
```

Snoop 的意思是**监听、探查**。

在经典 Snooping Protocol 中，**所有** Cache Controller 都连接到某种**支持广播的互连介质**，例如 **Shared Bus**。

当一个 Cache Controller **在 Bus 上发起一致性事务**时，**其他所有** Cache Controller **都能够观察到该事务**。

每个 Cache Controller 根据事务中的地址查询自己的 Cache，判断：

1. 我**是否持有**该 Cache Block？
2. 如果持有，目前是**什么状态**？
3. 当前请求是否会影响我的**读写权限**？
4. 我是否需要**提供最新数据**？
5. 我是否需要修改**本地 Cache Line 状态**？

这就是 Snooping 的基本思想。

---

#### 2.4.2 Snooping Example

系统情况：

- 两个 Processor，分别为 A、B。
- 使用 Write-back Cache。
- 使用 Write-invalidate 策略。
- 使用 Snooping Protocol。
- 初始 \(X=0\)。

那么有如下调度表：

| 步骤 | Processor Activity | Bus Activity | Cache A | Cache B | Memory |
|---:|---|---|---|---|---:|
| 0 | Initial | — | — | — | 0 |
| 1 | A reads X | Read Miss | 0 | — | 0 |
| 2 | B reads X | Read Miss | 0 | 0 | 0 |
| 3 | A writes 1 to X | Invalidation | 1 | Invalid | 0 |
| 4 | B reads X | Read Miss | 1 | 1 | 1 |

**Time 0**：Processor A 和 Processor B 的 Cache 都没有 X 的副本，主存中 X 的值为 0。

**Time 1**：Processor A 执行 `Load X` 发生 Cache miss，从主存中读取 X 的值 0，并将其缓存到 Cache A 中。

**Time 2**：Processor B 执行 `Load X` 也发生 Cache miss，从主存中读取 X 的值 0，并将其缓存到 Cache B 中。

**Time 3**：Processor A **想要**执行 `Store 1 into X`，将 X 的值更新为 1。但是 Cache A **不能直接修改并继续允许 Cache B 使用原来的副本**，需要通过 **Bus 广播 Invalidation Request**。

```mermaid
sequenceDiagram
    participant A as Cache A
    participant Bus as Shared Bus
    participant B as Cache B

    A->>Bus: Invalidate X
    Bus->>B: Snoop Invalidate X
    B->>B: Tag Lookup
    B->>B: Mark X Invalid
    B-->>Bus: Invalidation Complete
    Bus-->>A: Ownership Granted
    A->>A: Write X = 1
```

此时：

- **Cache A**: X=1，有效，可修改
- **Cache B**: X=0，无效
- **Memory**: X=0，过时

**Time 4**：现在 Processor B 再次读取 X。由于 Cache B 中对应的 **Cache Line 已经失效**，因此发生 Cache Miss。但是如果 Processor B 像单核一样直接去访问主存，**可能会读取到过时的值 0**。为了保证 Cache Coherence，Cache B 必须通过 Bus 广播 Read Miss 请求。

```mermaid
sequenceDiagram
    participant B as Cache B
    participant Bus as Shared Bus
    participant A as Cache A
    participant M as Main Memory

    B->>Bus: Read Miss X
    Bus->>A: Snoop Read X
    Bus->>M: Read Request X
    A->>A: Tag Match and Dirty
    A-->>Bus: Dirty Intervention
    Bus-->>M: Suppress Stale Response
    A->>Bus: Latest Data X = 1
    Bus->>B: Fill X = 1
    Bus->>M: Write Back X = 1
```

Cache A 在监听到 Read Request 后，发现：

- 自己**持有目标 Cache Line**。
- 该 Cache Line 是 **Dirty** 的。
- Main Memory 中的**数据已经过时**。
  
于是 Cache A **介入这次请求，提供最新数据**。

这种行为通常称为 **Intervention**，其中直接向其他 Cache 提供数据的过程也称为 **Cache-to-Cache Transfer**。

按照当前架构模型，A 提供数据的同时，**Main Memory 也被更新**。

最终：

$$C_A[X]=C_B[X]=M[X]=1$$

需要注意，其他协议允许共享脏数据，例如 MOESI 中的 Owned 状态，因此 **Cache-to-Cache Transfer 并不普遍要求同步更新主存**。


!!! Attention "aborts the memory access"
    If a processor has dirty copy of requested cache block, **it provides it in response to a read request and aborts the memory access**.

    这里的 "abort the memory access" 是什么意思？我们依旧沿用上述案例。

    假设 Cache B 发起 Read Miss 后，**以下操作可以并行进行**：

    - **Memory Controller** 开始准备读取 DRAM。
    - **Cache A** 查询自己的 Tag Array。
    - **其他 Cache Controller** 同样查询自己的 Tag Array。
        
    假如 Cache A 检测到 Dirty Hit，它就需要通知整个系统：“Main Memory 中的数据已经过时，**本次请求应由我提供数据**”。

    于是原本来自 Main Memory 的数据响应需要被取消或抑制。

    这里的 abort **可以有不同的微架构实现**：
        
    - DRAM Read **尚未发起**，取消该读取请求。
    - DRAM Read **已经发起**，丢弃其返回结果。
    - Memory Controller 等待 Snoop Response，确认**没有 Dirty Owner 后再返回数据**。
        
    协议必须**保证旧的 Memory Data 不会被当作本次 Read Miss 的正确响应**。

---

#### 2.4.3 Snoopy Protocol Implementation

这里有三个最基本的硬件实现条件。

1. 所有 Cache 能通过 **Broadcast** Medium 相互接触。
2. 每个 Cache **自己保存** Cache Block 的**一致性状态**。
3. 所有 Cache Controller **主动监听互连事务**。

##### Broadcast Medium & Write Serialization

经典 Snooping Protocol 通常**建立在 Shared Bus 之上**。Shared Bus 天然具有两个非常有利的性质。

1. **Broadcast**：**所有 Cache Controller 都可以监听到总线上发起的事务**。
    - 因此 Requester **不需要事先知道**：到底哪几个 Cache 中存在这个地址的副本？它只需要广播请求，其他 Cache Controller 会**自行判断**是否需要响应。
2. **Write Serialization**：**总线事务是串行化的**，因此所有 Cache Controller 都会按照相同的顺序观察到总线上的事务。
    - 因此如果有**多个 Processor 同时发起**对同一个 Cache Block 的写请求，**总线仲裁器**会决定哪个请求先获得总线访问权。其他请求则必须等待。
    - 这为实现对同一地址的 **Write Serialization** 提供了非常方便的硬件基础

##### Cache Coherence State

原来的单核 Cache State 通常只需要维护：

| 字段 | 作用 |
|---|---|
| Valid | 当前 Cache Line 是否有效 |
| Dirty | 当前数据是否需要写回 |
| Tag | 标识目标地址 |
| Data | 实际数据 |

现在我们需要添加上：**Cache Coherence State**，例如 MESI 状态，这一点我们在后续章节中会详细讨论。

##### No Centralized State Is Kept

Snoopy Protocol 的一个重要特点是：**没有中央化的状态记录**。

例如某个 Cache Line 在不同 Processor Private Cache 中的状态可以不同：

- Cache A: Shared
- Cache B: Invalid
- Cache C: Invalid
- ...

在经典 Snooping 系统中，Cache A 通常知道自己是否持有一个 Shared/Modified 状态的 Cache Line。但是它不必知道：

- Cache B 是否拥有同一副本？状态如何？
- Cache C 是否拥有同一副本？状态如何？
- Cache D 是否拥有同一副本？状态如何？
- 整个系统到底有多少个 Sharer？

系统中也**不需要有一个集中式表格**记录每一个 Cache Line 的所有副本状态——这是 **Directory Protocol** 的做法。而在 **Snoopy Protocol** 中，每个 Cache Controller **只需要维护自己 Cache 中的状态**，并通过监听总线事务来判断是否需要响应。

#### 2.4.4 Cache Coherence State

我们在这一节单独介绍 Cache Coherence State。

这里自然引出**缓存行状态机模型（Cache Line State Machine Model）**，例如 MSI、MESI 乃至更复杂的 MOESI 和 MESIF，它们都是 Cache Coherence State 的转换规范。

Cache Line State Machine Model **不绑定**到 Snoopy Protocol 或 Directory Protocol。Snoopy Protocol 和 Directory Protocol 属于**一致性消息的传输与追踪机制**（**互连拓扑实现方式**）——它们都可以采用 MSI、MESI、MOESI 或 MESIF 等状态机模型。

##### MSI

MSI 是最基础、最经典的一致性状态机，它包含三个状态：

- **Modified (M)**：**该缓存行仅存在于当前核心的 Cache 中**，且数据已被修改（脏数据，**Dirty**），与主存中的值不一致。当前核心拥有**唯一的读写权**，后续替换出 Cache 时必须写回主存。
- **Shared (S)**：**该缓存行可能同时存在于一个或多个核心的 Cache** 中，且数据是**干净**的。
    - 所有持有 S 状态的核都只有**只读权限**；若要写入，必须先向其他核**发送 Invalidate 请求**。
    - Shared 强调**允许存在**其他共享者，并**不保证**实际上一定存在其他共享者
- **Invalid (I)**：该缓存行**在当前 Cache 中无效（已过期）**，读写该地址都会触发 Cache Miss。

> **MSI 的性能痛点**：当一个核心单线程顺序执行“先读变量 X，紧接着修改变量 X”时：**第一次读取只能进入 S 状态**（不管来自 Memory 还是 Cache）；紧接着写入时，即便实际上**没有其他核缓存 X**，也必须**再发一次总线/目录失效事务**才能从 S 升为 M，**浪费带宽**。

##### MESI

MESI 在 MSI 的基础上增加了一个状态，其余状态与 MSI 模型含义一致：

- **Modified (M)**：**该缓存行仅存在于当前核心的 Cache 中**，且数据已被修改（脏数据，**Dirty**），与主存中的值不一致。当前核心拥有**唯一的读写权**，后续替换出 Cache 时必须写回主存。
- **Exclusive (E)**：该缓存行**仅存在于当前核心的 Cache 中，但数据是干净的，与主存一致**。
    - 当前核心拥有**隐式的独占权**——如果它随后要修改该数据，**无需发送任何总线广播或目录通知**，可以直接在本地静默将状态从 E 切换为 M。
- **Shared (S)**：**该缓存行可能同时存在于一个或多个核心的 Cache** 中，且数据是**干净**的。
- **Invalid (I)**：该缓存行**在当前 Cache 中无效（已过期）**，读写该地址都会触发 Cache Miss。

### 2.5 Example: MSI State Transition

#### 2.5.1 MSI 状态转换总表

**处理器请求侧总表**：

| ID | **Request Type** | **Source** | **State of addressed cache block** | **Type of cache action** | 功能与说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Y1** | Read hit | Processor | Shared 或 Modified | Normal hit | 直接从本地 Cache 读取数据。 |
| **Y2** | Read miss | Processor | Invalid | Normal miss | **在总线上发出读缺失**请求。 |
| **Y3** | Read miss | Processor | Shared | Replacement | 地址冲突缺失：直接在总线上发出读缺失请求。 |
| **Y4** | Read miss | Processor | Modified | Replacement | 地址冲突缺失：先写回（write-back）原缓存块，再在总线上发出读缺失请求。 |
| **Y5** | Write hit | Processor | Modified | Normal hit | 直接向本地 Cache 写入数据。 |
| **Y6** | Write hit | Processor | Shared | Coherence | 在总线上发出 Invalidate 请求。此类操作常称为**升级缺失（upgrade miss）**或**所有权缺失（ownership miss）**，因为它们不取数据，仅改变状态。 |
| **Y7** | Write miss | Processor | Invalid | Normal miss | 在总线上发出写缺失请求。 |
| **Y8** | Write miss | Processor | Shared | Replacement | 地址冲突缺失：直接在总线上发出写缺失请求。 |
| **Y9** | Write miss | Processor | Modified | Replacement | 地址冲突缺失：先 write-back 原缓存块，再在总线上发出写缺失请求。 |

**总线监听请求侧总表**：

| ID | **Request Type** | **Source** | **State of addressed cache block** | **Type of cache action** | 功能与说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **G1** | Read miss | Bus | Shared | 见右 | 允许共享 Cache 或主存来响应此次读缺失。 |
| **G2** | Read miss | Bus | Modified | Coherence | 其他核试图共享该数据：将本地缓存块放到总线上，并将自身状态改为 Shared。 |
| **G3** | Invalidate | Bus | Shared | Coherence | 其他核试图写该共享块；将本地缓存块置为 Invalid。 |
| **G4** | Write miss | Bus | Shared | Coherence | 其他核试图写该共享块；将本地缓存块置为 Invalid。 |
| **G5** | Write miss | Bus | Modified | Coherence | 其他核试图写某个在别处独占的块；将本地缓存块写回（write-back），并在本地 Cache 中将其状态置为 Invalid。 |

先统一符号约定：

* **核 A（控制器 $C_A$）**：本次发出访存**请求的发起方**，目标物理地址所在的缓存块记为 **$X$**。
* **牺牲块 $Y$**：仅在发生 **Conflict Miss** 时出现，指当前占据该 Cache 槽位、但 Tag 不匹配的**旧数据块 $Y$**（$Y \neq X$）。
* **核 B（控制器 $C_B$）**：泛指挂在总线上的**其他所有监听处理器**。
* **Memory**：低层共享存储（主存或共享 LLC）。

#### 2.5.2 Read

##### Y1: `Read hit` + `Shared` 或 `Modified` → `Normal hit`

* **触发情景**：核 A 读地址 $X$，查本地 Tag 命中，且状态为 `S` 或 `M`。
* **请求端 $C_A$**：直接从本地 Data Array 读出数据返回给核 A。
* **总线 / 其他核 $C_B$ / Memory**：**完全无动作**，不占用总线，**不触发任何G Entry**。
* **状态变化**：$C_A$ 中 $X$ 状态不变；其他核状态不变。

##### Y2: `Read miss` + `Invalid` → `Normal miss`

* **触发情景**：核 A 读地址 $X$，映射到该槽位处于 `I` 态。
* **请求端 $C_A$**：向总线仲裁器申请总线；获得授权后，在总线上广播 `Read miss (X)`，并等待数据返回。
* **总线行为**：广播地址 $X$ 与 `Read miss` 命令，总线上所有其他控制器与 Memory 同步 Snoop。
* **其他核 $C_B$ 与 Memory 的响应（对应G表 G1 / G2）**：
    * **情况 ①（所有 $C_B$ 均无 $X$ 或为 `I`）**：其他核忽略；**Memory** 响应，把块 $X$ 放到数据总线上。
    * **情况 ②（存在 $C_B$ 持有 $X$ 且为 `Shared` $\to$ 触发 G1）**：$C_B$ 监听到后保持 `S → S`；由 **Cache B / Memory** 响应并把块 $X$ 放到总线上。
    * **情况 ③（存在 $C_B$ 持有 $X$ 且为 `Modified` $\to$ 触发 G2）**：此时 $C_B$ 是全系统唯一最新脏副本（Memory 里是旧值）！系统立刻发出拦截信号**中止 Memory 的读响应**，主动把本地脏块 $X$ 放到数据总线上供 $C_A$ 接收。同时 **Memory** 顺便“旁听”把这份最新数据写回更新，消除主存过时状态。$C_B$ 将自身状态降级为 `M → S`。
* **状态变化**：
    * $C_A$ 接收块 $X$ 填入本地槽位，状态变为 `I → S`（注意：纯 MSI 下即便全系统只有 $C_A$ 读它，也会进 `S` 态）；
    * 若有 $C_B$ 原为 `M`，则变为 `S`。

##### Y3: `Read miss` + `Shared` → `Replacement`

* **触发情景**：核 A 读地址 $X$，但映射到该槽位里发现是**旧块 $Y$**（Tag 不匹配，冲突缺失），且 $Y$ 为 `Shared` 态。
* **请求端 $C_A$**：因为 $Y$ 是 `S` 态，主存一定有最新副本，**无需写回主存**，直接静默驱逐$Y$；然后立即抢占总线，广播 `Read miss (X)`。
* **总线 / 其他核 $C_B$ / Memory**：针对 $X$ 的总线过程与 **Y2 完全一致**（对 $X$ 触发 **G1** 或 **G2**；其他核如果也缓存了 $Y$，不受任何影响）。
* **状态变化**：
    * $C_A$ 该槽位丢弃旧块 $Y$，装入新块 $X$ 并置为 `S`；
    * 其他持有 $X$ 且为 `M` 的核按 G2 变为 `S`。

##### Y4: `Read miss` + `Modified` → `Replacement`

* **触发情景**：核 A 读地址 $X$，发生地址冲突，槽位里的**旧块 $Y$** 为 `Modified` 态。
* **请求端 $C_A$**：绝不能直接覆盖 $Y$，必须执行**两段式总线事务**：
    1. **Step 1（驱逐写回 $Y$）**：先申请总线，发起 `Write-Back (Y)`，把脏数据 $Y$ 写回 **Memory**。
    2. **Step 2（获取新块 $X$）**：腾空槽位后，再在总线上广播 `Read miss (X)`。
* **总线 / 其他核 $C_B$ / Memory**：
    * **Step 1**：**Memory** 接收并更新 $Y$（因 $C_A$ 原为 `M` 态，其他核绝不可能有有效 $Y$，其他核无动作）。
    * **Step 2**：针对 $X$ 的总线广播与 **Y2 完全一致**（对 $X$ 触发 **G1** 或 **G2**）。
* **状态变化**：
    * $C_A$ 的旧块 $Y$ 写回主存并移出 Cache；新块 $X$ 装入本地并置为 `S`；
    * 其他持有 $X$ 且为 `M` 的核按 G2 变为 `S`。

---

#### 2.5.3 Write

##### Y5: `Write hit` + `Modified` → `Normal hit`

* **触发情景**：核 A 写地址 $X$，查本地 Tag 命中，且状态已经是 `Modified`。
* **请求端 $C_A$**：`M` 态代表自己早已拥有独占写权，**直接把新数据写入本地 Data Array** 即可。
* **总线 / 其他核 $C_B$ / Memory**：**完全无动作**
    * 零总线开销，**不触发任何G Entry**；
    * Memory 中仍保持过时旧值。
* **状态变化**：$C_A$ 中 $X$ 保持 `M → M`。

##### Y6: `Write hit` + `Shared` + `Coherence`

* **触发情景**：核 A 写地址 $X$，本地 Tag 命中，但状态是只读的 `Shared`，即本地有最新数据，但缺少独占写权限。
* **请求端 $C_A$**：无需重新搬运数据！只需申请总线，在地址/控制总线上广播一条轻量的 `Invalidate (X)`，等待总线事务完成后，把新值写入本地 Cache。
* **总线行为**：广播 `Invalidate (X)`
    * **不占用数据总线**，省带宽；
    * 同时可能需要总线仲裁解决并发写冲突。
* **其他核 $C_B$ 与 Memory 的响应（仅对应G表 G3）**：
    * **存在 $C_B$ 持有 $X$ 且为 `Shared` $\to$ 触发 G3**：$C_B$ 监听到后，立刻将自己本地的 $X$ 标记作废（`S → I`）。
    * **Memory**：**无动作**。
* **状态变化**：
    * $C_A$ 将 $X$ 升级为 `S → M` 并完成写入；
    * 所有其他持有 $X$ 的核由 `S → I`。

> **如果核 A 和核 B 同在 `S` 态、同一拍都想写 $X$ 怎么办？** 
> 总线仲裁会 **Serialize** 两者：假设核 A 抢赢总线，先广播 `Invalidate`，核 B 监听到后触发 **G3** 被作废成 `I`；下一拍轮到核 B 拿到总线时，核 B 发现自己本地已经是 `I` 态了，它的写请求就不再是 Y6，而是退化为下面的 **Y7（`Write miss` in `I`）** 去重新把核 A 的最新数据拉过来！

##### Y7: `Write miss` + `Invalid` → `Normal miss`

* **触发情景**：核 A 写地址 $X$，本地槽位处于 `Invalid` 态既缺数据，又缺写权限；
    * 现代 Cache 通常采用 **Write-Allocate**，因为核 A 可能只改 64B 块中的 4 个字节，必须先把**整块最新数据**拿回来再局部修改。
* **请求端 $C_A$**：申请总线，广播 `Write miss (X)`
    * 含义是“给我最新数据，同时你们统统作废！”。
* **总线行为**：广播地址 $X$ 与 `Write miss` 命令。
* **其他核 $C_B$ 与 Memory 的响应（对应G表 G4 / G5）**：
    * **情况 ①（所有 $C_B$ 均无 $X$ 或为 `I`）**：其他核忽略；**Memory** 将整块 $X$ 放到总线上响应 $C_A$。
    * **情况 ②（存在 $C_B$ 持有 $X$ 且为 `Shared` $\to$ 触发 G4）**：$C_B$ 监听到后立刻把本地副本作废（`S → I`）；同时由 **Cache B / Memory** 将整块 $X$ 放到总线上响应 $C_A$。
    * **情况 ③（存在 $C_B$ 持有 $X$ 且为 `Modified` $\to$ 触发 G5）**：$C_B$ 手握全系统唯一脏副本，$C_B$ 拦截中止 Memory 的响应，将脏块 $X$ **写回/放到总线上**供给 $C_A$ 接收，并同步写回更新 Memory；同时 $C_B$ 将本地 $X$ 彻底作废（`M → I`）。
* **状态变化**：
    * $C_A$ 收到整块最新 $X$ 后，把要写入的新值覆盖进对应字节，状态置为 `I → M`；
    * 其他所有核中的 $X$ 无论原为 `S`（G4）还是 `M`（G5）全部变为 `I`。


##### Y8: `Write miss` + `Shared` → `Replacement`

* **触发情景**：核 A 写地址 $X$，发生地址冲突，槽位里的**旧块 $Y$** 为 `Shared` 态。
* **请求端 $C_A$**：因 $Y$ 是干净的 `S` 态，无需写回，直接驱逐覆盖 $Y$；随后申请总线，广播 `Write miss (X)`。
* **总线 / 其他核 $C_B$ / Memory**：
    * 针对 $X$ 的总线过程与 **Y7 完全一致**，对 $X$ 触发 **G4** 或 **G5**；
    * 其他核中的 $Y$ 不受影响。
* **状态变化**：
    * $C_A$ 丢弃 $Y$，装入 $X$ 并完成新值写入，状态置为 `M`；
    * 其他持有 $X$ 的核全部变为 `I`（原 `M` 态者按 G5 先提供/写回数据）。

##### Y9: `Write miss` + `Modified` → `Replacement`

全表硬件**开销最大、延迟最长**的路径。

* **触发情景**：核 A 写地址 $X$，发生地址冲突，槽位里的**旧块 $Y$** 为 `Modified` 态。
* **请求端 $C_A$**：同样必须执行**两段式总线事务**：
    1. **Step 1（驱逐写回 $Y$）**：先申请总线，发起 `Write-Back (Y)`，把脏牺牲块 $Y$ 写回 **Memory**。
    2. **Step 2（获取独占新块 $X$）**：写回完成后，再在总线上广播 `Write miss (X)`。
* **总线 / 其他核 $C_B$ / Memory**：
    * **Step 1**：**Memory** 接收并更新 $Y$。
    * **Step 2**：针对 $X$ 的总线过程与 **Y7 完全一致**（对 $X$ 触发 **G4** 或 **G5**）。
* **状态变化**：
    * $C_A$ 的旧块 $Y$ 写回主存并移出 Cache；新块 $X$ 装入本地并完成写入，状态置为 `M`；
    * 其他持有 $X$ 的核按 G4/G5 全部变为 `I`。

---

这 9 条状态转换事务落到 RTL 硬件规范上，其实很规整：

1. **总线命令其实只有 4 种**：`Read miss (BusRd)`、`Write miss (BusRdX)`、`Invalidate (BusUpgr)`、以及冲突替换脏块时的 `Write-Back`。
2. **Y2/Y3/Y4 是一组（发 `Read miss`）**，**Y7/Y8/Y9 是一组（发 `Write miss`）**——每组三条的唯一区别，只是发总线请求前需不需要**先处理冲突槽位**里的旧块 $Y$（`I` 直接用、`S` 直接覆盖、`M` 先 `Write-Back`）。
