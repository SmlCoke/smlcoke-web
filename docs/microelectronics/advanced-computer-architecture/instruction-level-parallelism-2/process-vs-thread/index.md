# Comparation: Process vs Thread

## I. Concepts

- **Process（进程）**：OS 管理资源和地址空间的基本单位。
- **Software Thread（软件线程）**：操作系统或用户态运行时调度的一条独立指令执行流。
- **Hardware Thread（硬件线程）**：CPU 中能够独立维护执行上下文、供软件线程运行的硬件执行上下文。

其中，Process 和 Software Thread 是**OS 层面**的概念，而 **Hardware Thread 是 CPU 微架构层面**的概念。

### 1.1 Process: 进程

**进程是程序的一次执行实例，也是操作系统进行资源管理和隔离的基本单位。**

每个进程通常具有：

- 独立的虚拟地址空间及对应的 Page Table。
- 独立的资源管理信息，如文件描述符表、进程 ID 等。
- 一个或多个 Software Threads。

### 1.2 Software Thread

**线程是进程内部的一条独立执行流，通常也是操作系统 CPU 调度的基本单位。**

同一个 Process **可以创建多个 Software Threads**，这些 Software Threads：

- 共享虚拟地址空间、代码段、全局变量、Heap 等进程级资源。
- 各自具有独立的 PC、架构寄存器**执行上下文**、**Stack**、Thread-Local Storage（TLS）等线程级状态。

例如：

```
pthread_create(&t1, ...);
pthread_create(&t2, ...);
```

这会在软件层面创建两个线程。

另外，**Software Thread既可以由 OS Kernel 直接管理，也可以由 User-Level Runtime 管理**，例如协程或 Green Threads。

### 1.3 Hardware Thread（硬件线程）

**Hardware Thread 是处理器中具有独立架构执行状态的硬件上下文，通常表现为一个可供操作系统调度的 Logical CPU**。

例如，一个 CPU Core 支持 2-way SMT：

- 具有两个逻辑执行上下文，每个都有**独立的 PC**、**独立的架构寄存器**、**独立的 Register Rename Map**等。
- 两个 Hardware Threads 共享 Core 内的许多执行资源，例如 ALU、FPU、执行流水线以及 Cache。

> Example: Intel Core i9-13900HX 有 8 个 P-Cores 和 16 个 E-Cores，而每个 P-Core 支持 2-way SMT，因此总共有 24 个物理核，8 × 2 + 16 × 1 = 32 个逻辑核。

操作系统可以**将两个不同的 Software Thread 同时调度到这两个 Hardware Threads 上执行**。

**Hardware Thread 不等于 Software Thread**。Software Thread 数量可以远多于硬件线程数量，操作系统通过时间复用进行调度。

此外，N-way SMT 不意味着每周期只能发射 N 条指令。**线程数与指令发射宽度是两个独立参数**。

## II. 资源的独立与共享

### 2.1 Process 和 Software Thread

考虑**不同 Process** 和**不同 Software Thread** 的资源独立性与共享性：

| 资源                    | 同一进程的不同软件线程         | 不同进程          |
| --------------------- | ------------------- | ------------- |
| 虚拟地址空间                | 通常共享                | 通常独立          |
| Page Table            | 通常共享                | 通常独立          |
| PC、架构寄存器状态            | 每线程独立               | 通常独立         |
| Stack                 | 每线程独立的栈区域           | 各自线程的栈        |
| Heap、Global Variables | 共享                  | 默认隔离          |
| 文件描述符表                | 通常共享                | 默认独立，可继承或显式共享 |
| ALU、FPU、执行流水线         | 可以共享                | 可以共享          |
| L1 / L2 / LLC         | 取决于 Core / Cache 组织 | 同样取决于硬件组织     |


**物理硬件资源（尤其是 ALU, Cache）的共享**主要取决于 CPU 的 Core / SMT / Cache 拓扑，而不取决于两个执行流是否属于同一个进程。

例如：

- 两个 Software Thread 位于同一个 Process，并运行在两个不同的 CPU Core 上：它们**不共享同一组 ALU，但可能共享 LLC**。
- 两个 Software Thread 位于同一个 Process，并运行在同一个 CPU Core 的两个 Hardware Threads 上：它们**可以共享 ALU、FPU、Cache 等物理资源**。
- 两个 Software Thread 属于不同 Process，却运行在同一个 CPU Core 的两个 Hardware Threads 上：它们可以共享 ALU、FPU、Cache 等物理资源。
- 两个 Software Thread 属于不同 Process，并且运行在两个不同的 CPU Core 上：它们**不共享 ALU、FPU，但可能共享 LLC**。

因此，**Process/Software Thread 是 OS 层面的概念，而 Core/Hardware Thread 是 CPU 微架构层面的概念。**

### 2.2 SMT

SMT 的不同 Hardware Threads 只需要复制部分资源，而非复制出完成的 CPU Core：

| 硬件资源 | 是否需要独立 |
| --- | --- |
| PC | 每个 Hardware Thread 独立 |
| Architectural Register State | 每个 Hardware Thread 独立 |
| **部分控制状态、异常状态** | 每个 Hardware Thread 独 |
| **Register Rename Map** | 每个 Hardware Thread 独立 |
| ALU、FPU、执行流水线 | 通常共享 |
| RS、ROB、PRF|	可以共享物理容量，但必须区分线程及其状态 |
| L1 Cache、TLB| 通常共享，必要时区分地址空间 |

## III. Context Switch

### 3.1 Software Thread Context Switch

假设在同一 Hardware Thread 上，OS 将执行流从 Thread A 切换到 Thread B。

操作系统需要：

1. 保存 A 的寄存器上下文、PC 等执行状态。
2. 切换内核调度状态，必要时切换内核栈。
3. 恢复 B 的寄存器上下文。
4. 从 B 保存的 PC 继续执行。

如果 A、B 属于**同一个进程**，通常**无需切换虚拟地址空间及页表根**。

### 3.2 Process Context Switch

如果 A、B 属于不同进程，除了上述线程上下文切换外，通常还需要：

- 切换当前地址空间的 Page Table Root，例如 RISC-V 的 `satp`。
- 更新地址空间相关的 CPU 状态。
- 根据 TLB 的 ASID/PCID 支持情况进行必要的 TLB 管理。

但是，**进程切换不一定需要清空所有 Cache 或 TLB**。现代 CPU **可利用 ASID/PCID 保留不同地址空间的部分 TLB 项**；Cache 通常也不会因为普通进程切换而整体 Flush。

|            | 同进程线程切换 | 跨进程切换  |
| ---------- | ------- | ------ |
| 保存/恢复执行上下文 | 需要      | 需要     |
| 切换页表根      | 通常不需要   | 通常需要   |
| TLB 管理     | 通常较简单   | 可能增加开销 |
| 典型开销       | 相对较低    | 通常较高   |

注意，这里所谓的进程切换，在现代操作系统中通常具体表现为**切换到属于另一个进程的软件线程**。

### 3.3 Hardware Thread Switching

这就是 ILP Multithreading 章节涉及的概念，与 OS Context Switch 不同。

例如 Fine-Grained Multithreading 中：

```
Cycle 1: Hardware executes Thread A
Cycle 2: Hardware executes Thread B
Cycle 3: Hardware executes Thread C
Cycle 4: Hardware executes Thread A
```

CPU 已经**为每个 Hardware Thread 保留执行上下文**，因此**无需每周期都由操作系统保存和恢复寄存器**。因此这种线程间的硬件选择通常不需要 OS 参与，能够以周期级粒度进行。

SMT 更进一步，允许同一周期发射来自多个 Hardware Threads 的指令。

## IV. Other Confused Concepts

| 概念                  | 准确理解                                   |
| ------------------- | -------------------------------------- |
| **Concurrency（并发）** | 多条执行流在重叠时间区间内取得进展，**不要求同一时刻真正执行**          |
| **Parallelism（并行）** | 多条执行流**在物理硬件上同时执行**                        |