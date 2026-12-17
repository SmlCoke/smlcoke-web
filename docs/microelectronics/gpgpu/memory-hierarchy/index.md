# Memory Hierarchy

## I. Overview

GPGPU 采用大规模线程并行的架构提高计算性能，因此其对存储架构的带宽要求远高于 CPU。为此，GPGPU 采用了多种手段来提升存储访问的效率，包括：采用更大位宽、更加分立、更高吞吐的大容量存储器，例如 GDDR 或 HBM；设计更加复杂化的存储层次结构以减少对全局存储器的访问。

![inverted-triangle](assets/inverted-triangle.webp)

区别于 CPU，GPGPU 的存储层次结构呈现出“倒三角形”的特点：**寄存器文件容量大、L1 Cache 容量小、L2 Cache 容量小**。虽然 NVIDIA Ampere 架构开始大幅增加了 L2 的容量，但是 RF 容量仍然占据很大比例。

GPGPU 之所以需要这么大的 RF，是为了能够支持更大规模的线程并行，并且通过**线程间的零开销切换**来提升访问性能。要实现零开销切换，就必须将**线程执行的上下文（尤其是寄存器的内容）保存在硬件资源中**，而不能像 CPU 那样反复去读些 DRAM 或 Cache。

大容量寄存器带来的一个问题就是**没法把 L1 Cache 和 Shared Memory 做得很大**。这可能会带来严重的 **Capacity Miss** 和 **Conflict Miss** 问题。例如，V100 中每个 SM 拥有 128KB L1 D-Cache，但这部分数据缓存需要被 SM 内的最多 2048 个 Threads 共享，因此分配到每个 Thread 的 L1 Cache 只有 64B。假设每个 Thread 需要访问 128B 的数据，那么就会出现严重的 Capacity Miss 问题。

此外，GPGPU 的访存操作通常呈现出**高度并行化**的特点。例如对每一个 Warp 的访存操作都会尽量用**访存请求合并**和**数据结果广播**的操作来提高访存效率。此外，GPGPU 的访存相比 CPU 可能更加精细和可自定义，例如 GPGPU 可以选择 Shared Memory, L1 D-Cache, Texture Cache, Constant Cache 等不同的存储来访问数据，以及给程序员提供了**调节 Shard Memory/L1 D-Cache 用量**和**调整 L1 D-Cache Replacement Policy 的能力**。


## II. Register File

### 2.1 GPGPU RF 的基本特点

GPGPU 中的 RF 有如下基本特点：

1. **采用 SRAM 实现**，因为需要**高容量**，而 FF 面积太大。此外，GPGPU 主频往往只有 1-2 GHz 左右，没有 CPU 要求那么搞，因此 SRAM 的访问延迟可以接受。
2. 利用**多 Bank 而 less ports 提供高吞吐**：因为 SRAM 中，读写端口增多会使得面接膨胀得非常厉害。因此 SRAM 通常采用多 Bank 的方式来提供高吞吐。每个 Bank 只有少量的读写端口，但是通过**多 Bank 的方式**可以实现高吞吐。GPGPU 在执行一个 Warp 时包含 32 个 Threads，如果需要读 3 个操作数寄存器，那么就需要 96 个 32bit 读操作能力，RF 必须提供足够的吞吐。

如下是一个 Pipeline 读多 Bank RF、数据写回“保留站”的示意图：

![pipeline-multibank-rf](assets/pipeline-multibank-rf.webp)

> 这里的 “RR/EX 流水线寄存器” 其实就类似 Superscalar CPU 中的 Reservation Station。

GPGPU 的每个 Warp 的寄存器在 RF 中的分布示意见：

![warped-register-distribution](assets/warped-register-distribution.webp)

在 GPGPU 中，一个 reg 通常**并不像 CPU 中那样只有 32bit**。因为在没有 Thread Divergence 的情况下，Warp 中所有 Thread 的行为是完全一致的，包括它们的指令、寄存器编号、访问模式等，因此 GPGPU 会把一个 Warp 所有 Thread 的同一编号的寄存器打包在一起，形成一个 **Warp Register**，**每个 Warped Register 位宽: $32 \times 32 \text{-bits} = 1024 \text{ bits}$**。

> 例如上图中，`r0` 就包含了 Wapr 0 Thread 0-31 的 R0 寄存器。而同一 bank 内的另一个 `r0` 则是 Warp 1 Thread 0-31 的 R0 寄存器。

此外，不同线程的数据**尽量交错分布**（Interleaved），以提高数据访问的并行性和效率。以上图为例，W0 的各个 Warped Register 尽量在分布在不同 bank，**以便在访问时可以同时从不同 bank 读出数据**，避免 **bank conflict**。

关于寄存器访问，这里还有几个概念需要补充：

- **ID/RR 流水线寄存器**：用于存放译码后的指令信息，包括要访问的寄存器编号、WID, RID 等信息。
- **Warp ID (WID)**: 用于标识当前指令属于哪个 Warp。
- **Register ID (RID)**: 用于标识当前指令要访问的寄存器编号。只有同时结合 **WID 和 RID** 才能**唯一确定**要访问的寄存器在 Multi-Bank RF 中的具体位置。 
- **Crossbar**：交叉开关，用于将不同 Bank RF 的数据路由到不同的 **RR/EX 流水线寄存器**。因为每个 Bank 只有少量端口，但是其读出的数据需要送往不同的流水线寄存器，因此需要这样一个结构来实现数据路由。
- **RR/EX 流水线寄存器**：用于存放从 RF 中读出的寄存器数据，供 EX 流水线使用。功能上类似一个 Reservation Station。

### 2.2 Bank Conflict

虽然我们尽量确保将 Warp 的寄存器分布在不同的 Bank 中，但是由于 RF Bank 数量有限，但是指令的访存模式灵活多变，因此实际执行时，不可避免地会出现 Bank Conflict。

例如我们依旧考虑上方的 **4-Bank RF 结构**以及 **Warp 寄存器分布**情况，假设指令**执行需要一个周期**。当我们遇到如下指令时：

```assembly
w0 i1: mad r2_2, r5_1, r4_0, r6_2
w1 i2: add r5_1, r5_1, r1_1
w2 i2: add r5_1, r5_1, r1_1
w3 i2: add r5_1, r5_1, r1_1
```

> 这里的寄存器名字后缀代表位于哪一个 bank。

可以得到如下的指令序列调度时序图：

![bank-conflict-temporal](assets/bank-conflict-temporal.webp)

- **第一个周期**，`W0 i1` 访问寄存器，由于 `r5_1, r4_0, r6_2` 分别位于不同的 Bank，因此可以同时访问，**没有 Bank Conflict**。
- **第二个周期**，`W1 i2` 访问寄存器，但是此时 `r5_1` 和 `r1_1` 都位于 Bank 1，因此只能访问其中一个寄存器，另一个寄存器需要等待下一个周期才能访问（**分时复用**），**发生了 Bank Conflict**。假设我们在当前周期选择访问 `r1_1`
- **第三个周期**，`W1 i2` 访问寄存器 `r1_1`，同时 `W0 i1` **写回** `r2_2`。
- **第四个周期**，`W2 i2` 访问寄存器 `r1_1`，并**准备在第五个周期访问冲突的寄存器** `r5_1`。
- **第五个周期**，本来轮到 `W2 i2` 访问 `r5_1`，但是由于 `W1 i2` 的执行结果需要写回 `r5_1`，因此只能先等待 `W1 i2` 写回；`W2 i2` 需要等到第六个周期才能访问 `r5_1`，**发生了 Bank Conflict**。
- **......**

遇到这种情况，我们可以改善 Warped Register 的分布方式，尽可能避免 Bank Conflict 的发生。


### 2.3 Operator Collector

![operator-collector](assets/operator-collector.webp)

**操作数收集器（Operator Collector）** 通过允许更多指令同时访问操作数，利用**多 bank 的并行性**来提高访问效率。

如下图，相比之前的结构，关键变化是 **RR/EX 流水线寄存器** 被**操作数收集器**取代。此时，每套指令进入u寄存器读取阶段后都会被分配一个**操作数收集单元**，Operator Collector 中包含多个操作数收集单元，允许**多条指令同时访问寄存器文件**。

这样，即使存在 Bank Conflict，**也可以通过多条指令同时访问寄存器文件来提高吞吐**。

Operator Collecting Unit 通常包含如下字段：

- **Valid**: 表示指令中是否包含该操作数的请求，因为并非每条指令都有 3 个源操作数。
- **WID**: 表示当前操作数属于哪个 Warp。
- **RID**: 表示当前操作数属于哪个寄存器编号。
- **Ready**: 表示当前操作数是否已经准备好（即是否已经从 RF 中读出）。
- **Operand**: 表示当前操作数的值。例如 $32 \times 32\text{-bits}=1024\text{  bits}=128 \text{ B}$。

## III. Shared Memory

数据缓存和共享存储器的统一结构和数据通路示意架构如下：

![shaerd-memory-datapath](assets/shaerd-memory-datapath.webp)

这块片上 SRAM 可能包含：

- Shared Memory
- L1 D-Cache
- Texture Cache
- Constant Cache

Shaerd Memory 和 L1 D-Cache 共享同一块片上 SRAM，**可以通过 `cudaFuncSetAttribute()` 来进行分配**。

Shared Memory 同样采用多 Bank 的方式来提供高吞吐。如下展示了一组包含 *128 个整型（4B）数据向量分布在 32 个 Bank 中* 的情况：

![multi-bank-shared-memory](assets/multi-bank-shared-memory.webp)

这种分布方式允许一个 Warp 的 32 个 Thread 一次读写全部的所需数据。

程序通过 `LDS Rdst, [addr]` 来访问 Shared Memory，其中 `addr` 是一个**32bit 的地址**，而一个 Warp 会同时产生 32 个这样的访存请求，对应 32 个地址。这些第十可以是连续的线性地址、也可以是无规则的随机地址，导致会出现不同的访存模式，并且可能产生 Bank Conflict。见下图：

![shared-memory-access-pattern](assets/shared-memory-access-pattern.webp)

无 Bank Conflict 的访问情况：

1. 多个 Thread **均访问不同的 Bank**
2. 多个 Thread 访问**同一个 Bank 的相同地址**。此时虽然访问的是同一个 Bank，但是由于请求的是同一个数据，因此可以通过 **广播（Broadcast）** 的方式来满足所有 Thread 的请求。

但是如果多个 Thread 访问同一个 Bank 的不同地址，就会产生 Bank Conflict，导致访存效率下降。


