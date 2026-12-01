# Instruction-Level Parallelism (ILP) and Its Exploration

> 前序笔记参考：
> 
> - [RISC-V 处理器 Pipeline 设计 1](../../processors/processor/index.md)
> - [RISC-V 处理器 Pipeline 设计 2](../../processors/processor-p2/index.md) 

## I. Basic MIPS pipelining

### 1.1 Pipeline is not So Simple

ILP 的目标是实现更低的 CPI，我们有 CPI 公式：

$$\rm{Pipeline CPI} = \rm{Ideal CPI}  + \text{Structural/Data/control hazard stalls}$$

这里存在一个 **Basic Block** 的概念，Basic Block 指的是：**一段线性代码序列，除了入口处外没有其他分支进入，除了出口处外也没有其他分支跳出**。

例如：

原始 C 代码

```c
int fib (int m) {
    int f0 = 0, f1 = 1, f2, i;
    if (m <= 1)
        return m;
    else {
        for (i = 2; i <= m; i++) {
            f2 = f0 + f1;
            f0 = f1;
            f1 = f2;
        }
        return f2;
    }
}
```

编译后的汇编代码：

![alt text](assets/image.webp)

Basic Block 的**典型大小为 3–6 条指令**，**因此必须跨分支进行优化**。

### 1.2 Data Dependence and Name Dependence

Data dependence = True Dependence: 数据相关/真相关，关注的**数据依赖**。
Name dependence: 因为**重复使用了相同的寄存器名（或内存地址名）而产生的伪相关**，包括 Antidependence (反相关) 和 Output dependence (输出相关)。

#### ① Data/True Dependence

指令序列案例：

```assembly
L:  L.D F0, 0(R1)
    ADD.D F4, F0, F2
    S.D F4, 0(R1)
    DADDUI R1, F1, #-8
    BNE R1, R2, L
```

对应名称：**RAW (Read After Write) 写后读冒险**。I1 还没写，I2 就要读。

**理解：**

1.  **依赖是程序的属性**：无论硬件怎么做，只要程序代码要求前一条指令先算出结果，后一条指令才能用，这个顺序就不能变。**这决定了指令计算的顺序**。
2.  **ILP 的上限（Upper bound on ILP）**：Data Dependence是程序本身带来的“天花板”。哪怕有无限宽的发射器、无限多的 ALU，也**无法突破这种数据流动的限制**。要打破它，只能靠编译器改变算法（比如重结合律）。

但是 Pipeline 是否停顿由微架构决定，**依赖（Dependence）** 是程序代码的性质，而 **冒险（Hazard）** 是微架构层面的现象。如果硬件有强大的 **Forwarding 甚至 Out-of-Order 机制**，Data Dependence 未必会导致流水线停顿

此外，内存依赖难以检测，例如：

```assembly
S.D 100(R4) 
L.D 20(R6)
```

这是体系结构中的经典难题。两条指令 `S.D` 和 `L.D` 可能访问同一个物理地址，但硬件在流水线中很难立刻判断出来。因为 `R4` 和 `R6` 里面的值在**运行时才知道**。这种**内存别名**会导致潜在的真相关，编译器为了安全通常不会把这两条内存指令重排。

#### ② Name Dependence

**Name Dependence 是实现乱序执行（OoO）的核心突破口**。


*   **Antidependence (反相关) → WAR (Write After Read) 读后写**
    
    ```assembly
    S.D F2, 0(R1)       // 用 R1 算地址
    DADDUI R1, F1, #-8  // 修改 R1
    S.D F2, 0(R1)
    DADDUI R1, F1, #-8
    BNE R1, R2, L
    ```

    后一条指令试图**写**一个寄存器，而前一条指令时读。如果乱序执行，**可能会把旧值覆盖了**。

*   **Output dependence (输出相关) → WAW (Write After Write) 写后写**

    ```assembly
    L.D F0, 0(R1)
    ADD.D F0, F0, F2
    S.D F4, 0(R1)
    DADDUI R1, F1, #-8
    BNE R1, R2, L
    ```

    两条指令都要**写**`F0`。如果乱序执行，后一条先写，前一条后写，最终 `F0` 的值就错了。

**关键理解**：

1.  **核心现象：没有信息流动**。WAR 和 WAW 仅仅是因为**名字相同（Name dependent）**！实际上 `DADDUI` 的 `R1` 和 `S.D` 的 `R1` 物理上根本不需要是同一个东西。它们没有真实的数据传递。
2.  **问题：重排序的障碍**。如果**硬件**想乱序执行，让后面的指令先跑，名称相关就会导致错误。
3.  **解决方案：寄存器重命名**：这是后面章节（比如 Tomasulo 算法）的核心。硬件动态分配一个物理寄存器来替代这个“名字”。比如上面右图，`ADD.D` 可以把结果写到一个内部隐藏的物理寄存器 `P1` 中，而不覆盖 `F0`。这样 WAW 就消除了。同理，WAR 也可以通过重命名消除。

---

## II. Complications in MIPS Pipelining

Multicycle operations

- Hazards
- Floating-point operations

Exceptions

- 在 MIPS 架构中，实现精确异常（precise exceptions）较为简单，因为在 EXE 或 MEM 阶段只会提交一个结果。
- 若在 execution 过程中状态可能发生变更，情况会变得更加复杂。例如 "Auto-increment addressing modes in IA-32"。

### 2.1 Multicycle Operations

这里首先需要明确两个概念：

- Latency: 从数据产生（某个指令开始执行）到数据可用（可以被后续指令使用）之间的周期数。可以理解为：**因为硬件计算单元的计算开销而导致的流水线需要 Stall 的周期数**

    > 当然，这种理解不准确，具体是否会 Stall 取决于指令间的举例以及 Fowarding 的实现。更准确的表述要加上约束：相邻两条指令，Fowarding 尽早转发。

- Initiation Interval: 同一个功能单元连续发射两条同类型指令之间需要等待的最少周期数。

例如如下不同硬件单元的 Latency 和 Initiation Interval：

![alt text](assets/image-1.webp)


*   **Integer ALU**：
    *   Latency = 0，因为它完成运算只需要消耗一个时钟周期，在有 Forwarding 的情况下，下一条指令在下一个运算周期就可以使用它的运算结果。
    *   Initiation 1。说明它是**全流水线**，每个周期都能吃进新指令。
*   **FP add / FP multiply**：
    *   Latency 分别 3 和 6，可以参见下面的微架构图，它们运算分别需要消耗 4 和 8 个时钟周期
    *   但 Initiation 都是 1。说明它们虽然是多周期的，但也是**全流水线（Fully Pipelined）**的，每个周期都可以发射一条新指令。
*   **FP divide (及整数除法)**：
    *   Latency 24
    *   Initiation **25**。这是最致命的！为什么是 25 而不是 1？因为除法器**极难做成全流水线（硬件太庞大）**。它通常是**非流水线或半流水线**的。也就是说，在 24 个周期算完之前，**除法器被独占**，**无法接收新的除法指令**。当然，这取决于除法器的具体实现。

**两种微架构图**

![alt text](assets/image-2.webp)

左图是早期设计，IF -> ID 之后，指令被分发给不同的功能单元（Integer, FP multiply, FP adder, FP divider）。
每个功能单元都是一个**单独的“大 EX 阶段”**。算完之后，大家统一汇合到 MEM -> WB 阶段。**问题**：不同延迟的指令在后级汇合时可能竞争 MEM / WB 资源，必须增加相应的冲突检测与停顿控制。

右图是进阶版本：由于浮点运算极慢，必须**把 EX 内部再细分为多级流水线**：

*   **Multiply**：被分成了 M1 到 M7，Latency 6。
*   **Adder**：被分成了 A1 到 A4。
*   **Divider**：那个巨大的**灰色大长条**，代表它是**不可细分的**，或者内部级联极长且**不能流水化**。
*   **注意数据的流向（右侧箭头）**：所有功能单元算完后，统一通过旁路（Bypass）或总线汇合到 `MEM / WB` 阶段。

所以，Multicycle Operations 带来的问题主要有三点：

1.  **结构冒险（Structural Hazards）**。例如：如果除法单元的 `Initiation Interval` 是 25，只要连续执行两条除法指令，第二条必须乖乖等 25 个周期才能进入除法器。这就是结构冒险。需要“排队站（Reservation Station）”来缓冲这些指令。
2.  **乱序完成（Out-of-Order Completion）**：
    *   由于延迟不同（ALU 只要 0 周期，除法要 24 周期），如果指令 1 是除法，指令 2 是加法。加法早就算完了，但除法还没算完。
    *   如果严格按顺序写回（In-Order Write-back），加法就必须等除法算完才能写寄存器，这会造成极大的流水线停顿。
    *   **这就引出了动态调度：允许指令乱序完成，但必须按顺序提交（In-Order Commit），以保证程序语义正确。**
3.  **精确异常（Precise Exceptions）**：
    *   如果一条需要执行 24 个周期的除法指令在最后时刻发生了除零异常，而此时后面的 10 条加法指令已经执行完毕并修改了寄存器，该如何恢复现场？这要求硬件有非常复杂的重排序缓冲（ROB, Reorder Buffer）。

#### Sturctural Hazards

观察如下流水线时空图：

![alt text](assets/image-3.webp)


*   **`MUL.D`**：经历了 M1-M7 和 MEM，要在 CC11 进行 **WB**。
*   **`ADD.D`**：经历了 A1-A4 和 MEM，也要在 CC11 进行 **WB**。
*   **`L.D`**：经历了 EX 和 MEM，同样也要在 CC11 进行 **WB**。

因为只有一个写端口，硬件无法在同周期把三个数据同时写进寄存器。这就是由“多周期操作”引发的经典**Structural Hazard**。必须有人停下来（Stall）。

**三种解决方案**：

1. **Adding more ports**
    *   **做法**：把寄存器堆从单写端口升级成多写端口（比如支持一周期同时写 3 个）。
    *   **缺点**：极其浪费，因为大部分时间端口是空闲的。并且增加寄存器的写端口意味着需要更多的译码逻辑、更宽的总线、成倍的晶体管。
2. **Track the use of the write port in ID stage**
    *   **做法**：既然我们知道各类指令的固定延迟（例如 MUL 是 8 个周期到 WB，ADD 是 5 个周期），那就在指令刚刚解码（ID 阶段）时，**算一算它将在未来的第几个周期到达 WB**。如果发现当前流水线里已经有一条指令预定了那个周期的写端口，就在 ID 阶段**提前让这条指令 Stall，不让它发射**。这叫**静态调度/硬件互锁（Interlock）**。
    *   **优点**：逻辑集中，不需要改动后面的流水线。著名的**记分牌（Scoreboard）算法**早期就是类似思想，在发射前通盘考虑。
    *   **缺点**：如果指令延迟不固定（比如访存指令遇到 Cache Miss，**可能在 MEM 停很久**），ID 阶段就算不准它什么时候到 WB 了，这套逻辑就会失效。
3. **Stall when it tries to enter either MEM or WB**
    *   **做法**：不做其他操作，指令正常往前执行。如果到了 MEM 或者 WB 阶段前，发现有其余指令在用写端口，当前指令就在原地等一个周期。这叫 **Backpressure（背压）**。
    *   **缺点**：如果 WB 堵住了，前面的 MEM 就不能进 WB，MEM 就得停；MEM 停了，前面的 EX 就进不来，EX 也得停……**整个流水线会一路堵到最前面的 IF 阶段**。这会导致硬件控制逻辑异常复杂（需要给每一段流水线加一堆 Valid/Ready 握手信号）。

> 这些是**旧时代（静态调度，按序执行）的痛点**。
> 如果不允许“乱序执行”，只要多个指令在 WB 撞车，要么在 ID 阶段硬等，要么在后面堵死。
> **后续高级架构的解法（引出下节课的核心）：**
> 
> 1.  **多端口寄存器堆**。
> 2.  **引入保留站（Reservation Station）和重排序缓冲（ROB）**：也就是 Tomasulo 算法。让这些指令不要直接去抢 WB，而是先算完放到一个名为 CDB（公共数据总线）的通道里排队。**写回阶段（Commit）**再按照程序原本的顺序，一条一条慢慢写回寄存器堆。
> 3.  **寄存器重命名（Register Renaming）**：如果写端口不够，我们可以**分配物理寄存器池**，让它们先写到不同的物理寄存器里，打破这种单一命名空间的硬件结构竞争。


#### Data Structural Hazards

##### WAW but no WAR

在经典的**按序发射** MIPS 流水线中，指令通常在 ID 阶段读取源操作数：

- **No WAR Hazard**：老指令已经在 ID 阶段读取操作数，年轻指令才有机会进入后面的写回阶段，因此不会发生“年轻指令先写，破坏老指令尚未读取的值”。
- **WAW Hazard 可能出现**：不同功能单元的 Latency 不同，年轻指令可能比老指令**更早完成并写回**，造成最终寄存器值错误。

例如：

```assembly
ADD.D F2, F4, F6  # I1：较早发射，多周期 FP ADD
L.D   F2, 0(R2)    # I2：较晚发射，但 Load 可能更早写回
```

![alt text](assets/image-4.webp)

程序要求 `F2` 最终保存 I2 的 Load 结果。如果 I2 先写回、I1 后写回，就会被 I1 的旧结果覆盖，产生 **WAW Hazard**。

两种处理思路：

1. **Delay Issue**：在 ID 阶段暂缓发射 `L.D`，直到可以保证老指令先写回。这是最直接的**硬件互锁方案**。
2. **Suppress Old Write**：如果能确定 I1 的结果不会再被后续指令读取，可以禁止 I1 对 `F2` 的过时写入；但需要额外的控制逻辑保证正确性。

##### More RAW Hazards due to Long Latency

对于长延迟 FP 运算，即使后续指令只依赖一个结果，也可能需要等待多个周期。例如：

```assembly
MUL.D F0, F4, F6  # F0 经过多级 FP Multiplier 才产生
ADD.D F2, F0, F8  # 必须等待 F0 可用
```

**Forwarding 的基本原理不变，但来源不再只是 EX/MEM 与 MEM/WB 转发**：Hazard Detection / Forwarding Unit 还要检查**多种功能单元的结果出口**，如之间微架构图的 `A4/MEM`、`M7/MEM`、`D/MEM` 等。

- 如果相关结果已经产生，可以从对应的功能单元结果端 Forwarding。
- 如果结果尚未产生，必须 Stall；

---

### 2.2 Out-of-Order Completion

多周期功能单元的另一个问题是：**按序发射（In-Order Issue）不代表按序完成（In-Order Completion）**。

示例：

```assembly
DIV.D F0, F2, F4      # I1：较早发射，仍未完成
ADD.D F10, F10, F8    # I2：较晚发射，已经完成
SUB.D F12, F12, F14   # I3：执行过程中发生异常
```

由于 DIV 的执行延迟比 ADD 更长，I2 可能先于 I1 完成，这就是 **Out-of-Order Completion**。注意，**这里不需要 Out-of-Order Issue**，只要功能单元延迟不同就可能出现。

如果 I2 已经写回寄存器，而 I3 又发生异常，处理器就必须回答：I1 尚未完成、I2 已经修改架构状态时，如何恢复到一个符合程序顺序的状态？

因此必须区分两个时刻：

- **Execution Completion**：功能单元完成计算，得到结果。
- **Architectural Commit**：结果对程序可见，正式改变架构状态。

在更高级的处理器中，可以允许乱序完成，但要**通过额外机制维持精确的提交顺序**。这也是下一节 Precise Exception 的核心问题。

---

### 2.3 Precise Exception

Precise Exception(精确异常): 流水线可以暂停，使得出错指令之前的指令得以完成，而**该指令之后的指令则可从头重新开始执行**。

**Precise Exception**要求发生异常时，处理器呈现一个与程序顺序一致的状态：

1. 异常指令**之前**的指令均已完成应有的架构状态更新；
2. 异常指令及其**之后**的指令没有留下不应存在的架构状态修改；
3. 保存正确的异常指令 PC，使程序能够在处理后继续或重新执行（如 Page Fault）。

#### 多个流水线阶段同时检测到异常

异常不一定只在一个阶段被发现：IF 可能检测到取指 Page Fault，ID 可能检测到非法指令，EX 可能检测到算术异常，MEM 可能检测到数据 Page Fault。

两个例子：

![alt text](assets/image-5.webp)

- **Case 1**：老指令 `L.D` 在 MEM 发生 Page Fault，年轻指令 `DADD` 在 EX 检测到算术异常。虽然两个异常在同一时刻出现，但应优先处理**程序顺序更早的 `L.D` 异常**。
- **Case 2**：老指令在 MEM 遇到 Data Page Fault，年轻指令在 IF 遇到 Instruction Page Fault。**同样不能因为年轻指令的异常在前端先被报告，就忽略老指令的异常**。

一种思路是为流水线中的指令携带 **Exception Status / Cause（Associated Status Vector）**，将异常信息与对应指令、PC 关联起来，在能够判断指令先后关系的位置选出需要报告的异常，并屏蔽年轻指令的副作用。

#### Exception 处理的流水线控制

经典 MIPS 流水线的 Exception 处理流程可以概括为：

1. 记录异常 PC 与原因
2. 禁止异常指令及年轻指令写入架构状态
3. 重定向取指到 Exception Handler。

对于深流水线或可能乱序完成的 FP 运算，真正困难的是：**年轻指令可能已经完成，甚至更新了寄存器，而老指令的异常才被发现**。

这时仅靠普通 Flush 不一定能恢复精确状态，必须**额外约束架构状态更新的顺序或保存足够的恢复信息**。相关的按序提交机制将在后面的 Dynamic Scheduling / ROB 中进一步学习。

---

### 2.4 Case Study: MIPS R4000 (Elective)

#### Superpipelining

MIPS R4000 是**深流水线（Superpipelining）** 案例。与经典五级流水线相比，它进一步拆分取指和数据访存阶段，共有 8 个阶段：

`IF → IS → RF → EX → DF → DS → TC → WB`

- **IF / IS**：两级取指，其中 IF 负责选择 PC 并启动 I-Cache 访问，IS 完成取指。
- **RF / EX**：译码、读取寄存器并检查 Hazard；随后完成 ALU 运算、地址计算或分支判定。
- **DF / DS / TC**：分阶段完成 D-Cache 数据访问和 Tag Check。
- **WB**：写回寄存器结果。

分级更细有利于缩短单级组合逻辑路径，但会增加结果产生与控制重定向的距离。例如：

- 紧邻 Load 的相关指令需要等待 **2 cycles**；
- Branch 的控制冒险代价为 **3 cycles**。

![alt text](assets/image-6.webp)

#### Floating-Point Pipeline

R4000 的 FP Pipeline **不是为每一种浮点指令完全复制一套硬件，而是组合使用 8 类执行阶段**：`U`（Unpack）、`S`（Shift）、`A`（Adder）、`R`（Round）、`E`（Exponent Test）、`M/N`（Multiplier）、`D`（Divider）。

运算参数如下：

| FP Operation | Latency | Initiation Interval |
| --- | ---: | ---: |
| Add / Subtract | 4 | 3 |
| Multiply | 8 | 4 |
| Divide | 36 | 35 |
| Square Root | 112 | 111 |

与之前的简化例子（FP ADD / MULT 的 Initiation Interval 均为 1）不同，**R4000 的实际浮点执行单元不能在每个周期启动同类运算**，因为**不同指令会复用内部的执行阶段**。

例如 P36 中，先发射一条 FP Multiply，再尝试连续发射 FP Add。某些发射时机下，Multiply 与 Add 会在相同周期争用 `A` 或 `R` 等阶段，因此即便两条指令**没有 RAW 数据依赖**，也必须推迟 Add 的发射。这是多周期流水线内部的 **Structural Hazard**。

![alt text](assets/image-7.webp)

## III. Branch Prediction

### 3.1 Branch Prediction Overview

Branch Prediction 的**必要性**：

- Pipelines deeper
- Multiple instruction issue (later): 几乎每个周期都会发生分支跳转，清空流水线 & 重新取更多指令
- Object-oriented programming: 更多难以预测的间接分支
- Dual of Amdahl’s Law: 其他形式的流水线停顿正在得到解决，因此分支延迟在CPI中所占的比例相对更大

**为什么分支预测可以有效**？

- 底层算法具有规律性
- 被处理的数据具有规律性
- 指令序列中的冗余源于人类/编译器思考问题的方式

Branch Prediction 的类型

- **Static Branch Prediction**: 使用先前运行时收集的性能分析数据。分支行为通常呈双峰分布，也就是说，单个分支通常强烈倾向于跳转或不跳转。
- **Dynamic Branch Prediction**: 通常比 Static 更有效

分支预测要解决的两个独立问题：

1. 预测分支**是否跳转**；
2. **如果跳转，下一条指令的地址是多少**。

### 3.2 Basic Dynamic Branch Prediction

> **Problem: Direction Prediction**

#### 3.2.1 Branch History Table (BHT)

BHT:

- 存储分支结果 (taken/not taken)
- 以最近的分支指令地址为索引：使用分支地址的一部分以减少表项数量

执行分支指令时

- 查表，期望预测结果与上次相同
- 从顺序后继地址或目标地址开始取指
- 如果预测错误，清空流水线并反转 BHT 中的预测值


#### 3.2.2 1-Bit BHT 的缺点

在两层循环的边界处，会连续预测错误两次，例如：

```assembly
L1:  for (i = 0; i < N; i++) {
        for (j = 0; j < M; j++) {
            // do something
        }
    }
```

导致：

![alt text](assets/image-8.webp)


#### 3.2.3 2-Bit BHT

仅在连续两次预测错误时才改变预测，本质上就是一个含有几个状态的有限状态机：

![2-Bit BHT FSM](assets/2-bit-bht-fsm.d2){layout="elk"}

**仅会在 inner loop 最后一次迭代时预测错误**，在外层循环边界处继续预测跳转（正确），因此在两层循环边界处只会失败一次。

#### 3.2.4 Limitation

![alt text](assets/image-9.webp)

*   **X轴**：误预测率，越往左越准。
*   **Y轴**：SPEC89 基准测试程序。
*   **图例对比**：
    *   **深灰色柱子**：4096 entries（4K 个表项），每个 2-bit。
    *   **浅灰色柱子**：Infinite entries（无限个表项），每个 2-bit。

**观察结论**：仔细对比深灰和浅灰柱子，会发现大部分程序（如 `doduc`, `spice`, `eqntott`）的误预测率**几乎没有变化**。只有极个别程序（如 `gcc`，误预测率从 12% 降到了 11%）在扩充表项容量后误预测率降低。
这就引出了一个结论：**对于基本的 2-bit 预测器，盲目增加表项容量，对于提升准确率的帮助微乎其微**。

##### 为什么会这样？

既然无限大都没用，说明误差不是表不够存导致的，而是“存储方式”或“预测逻辑”有根本缺陷：

1.  **别名冲突**：就算表无限大（假设有 $2^{32}$ 个表项），如果 PC 索引设计得不好，多个不同的分支指令还是会**映射到同一个表项里**。增大表项只能缓解冲突，不能从根本上消除复杂程序中的高频冲突。
2.  **“局部历史”的局限性（最致命的原因）**：2-bit 预测器只记录**这条分支指令自己过去的行为**。但很多分支的行为，是**和前面其他分支的结果强相关**的。例如

    ```c
    if (x == 0) { ... }  // 分支 A
    if (x == 0) { ... }  // 分支 B
    ```
    
    如果 A 分支“跳转”了（说明 x==0），那么 B 分支大概率也会“跳转”。但 **2-bit 局部预测器是瞎的，它看不到 A 发生了什么，它只能看 B 自己过去的表现**。如果 B 刚刚连续几次都没跳，它就会预测 B 不跳，结果错误。

既然增加表项容量（硬件资源堆砌）遇到了瓶颈，架构师们就必须在**算法**上做文章。这就引出了后续更高级的预测器。

---

### 3.3 Correlating Branch Predictor

> Look at recent behavior of **other branches (global)** rather than just the branch (local) we are trying to predict.

#### 3.3.1 Correlation 问题的提出

示例：

```c
if (aa == 2) /* b1 */
    aa = 0;
if (bb == 2) /* b2 */
    bb = 0;
if (aa != bb) /* b3 */
{ ... }
```

假设 `aa` 和 `bb` 初始都不为 2，并且**初始大概率非 0**，且它们每次进入这段代码时，可能被设为 2，也可能保持不变。

`b3` 是否跳转的逻辑推演：

*   **情况1**：如果 `b1` 跳转了（`T`，`aa` 被改成0），并且 `b2` 也跳转了（`T`，`bb` 被改成0）。那么此时 `aa == bb == 0`，`b3` 的条件 `aa != bb` 必然为**假**，所以 **`b3` 不跳转 (NT)**。
*   **情况2**：如果 `b1` 没跳（`aa !=2`），且 `b2` 跳了（`T`，`bb` 变成0）。那么 `aa != bb` 很大概率为**真**，所以 **`b3` 跳转 (T)**。
*   **情况3**：如果 `b1` 跳了（`T`，`aa` 变0），且 `b2` 没跳（`bb!=2`）。同理，**`b3` 跳转 (T)**。
*   **情况4**：如果 `b1` 和 `b2` 都没跳。那 `aa` 和 `bb` 还是原来的非 0 值，是否相等不好说，所以 `b3` 可能 `T` 也可能 `NT`。

**痛点在哪里？**

对于 `b3` 来说，它的行为**完全是受 `b1` 和 `b2` 操控的**。如果只用之前的 2-bit 局部预测器，它只看 `b3` 自己过去是不是跳了，它完全**看不到** `b1` 和 `b2` 刚才做了什么。这种因为**其他分支的结果与当前分支强相关**（Correlation）而导致的预测错误，就是引入相关预测器的根本原因。

#### 3.3.2 (m,n) Predictor

*   **m**：观察最近 **m** 个分支的历史行为（全局历史）。
*   **n**：使用 **n-bit** 的预测器（其实就是 n 个比特的饱和计数器，比如 2-bit）。

**硬件组织**方面，最重要的就**两个核心结构**：

*   **GBHR (Global Branch History Register)**：**全局分支历史寄存器**。
    *   它是一个 \(m\) 位的移位寄存器（Shift Register）。
    *   每次任何一条分支指令执行完毕（**不管是哪条**），如果跳转了，就在最右边塞入一个 `1`；如果没跳，塞入一个 `0`。同时最左边的位挤出去。
*   **PHT (Prediction History Table)**：预测历史表。
    *   **index 构成**：**“分支指令 PC 的低位（当然，要除去 offset）+ GBHR”** 拼接。可以理解为，**PHT 记录 $2^{K}$ 条分支指令，每个分支指令有一个子表**，子表的大小就是 $2^{m}$。
    *   每个 Entry 存放着一个 \(n\)-bit 的饱和计数器。

**容量大小分析**：考虑 GBHR 记录前 $m$ 个分支指令的历史，PHT 最多维护 $2^{k}$ 条分支指令的信息，那么整个 PHT 的大小通常是 \(n\times 2^{m+k}\) 左右。

**工作流程**：

1. Pipeline 遇到一条分支指令，提取当前 PC 和 GBHR。
2. 把 PC（的一部分，例如：`pc[2+k-1:2]`）和 GBHR **拼接**（或异或）作为**索引（Index）**，去查 PHT 表。
3. 查表拿到一个 \(n\)-bit 的值。
4. 通过 decode 逻辑（比如最高位为 1 预测 Taken，0 预测 NT）输出预测结果。
5. 当这条分支实际执行后，更新 GBHR（移入新结果），并更新 PHT 对应表项的计数器。

#### 3.3.3 (m,n) Predictor 工作示例

依旧考虑如下这段代码:

```c
if (aa == 2) /* b1 */
if (bb == 2) /* b2 */
if (aa != bb) /* b3 */
```

**设定前提**：

*   m=2, n=2, k=2
*   PHT 表项初始状态全为 `00`
*   GHBR 初始状态为 `00`
*   `b1`, `b2`, `b3` 的 PC 对应低位区段分别是 `01`, `10`, `11`
*   **查表规则（简化的 Index 计算）**：索引 = `PC低位拼接GBHR`。

1. **步骤 1：执行指令 b1**

    *   **当前状态**：GBHR = `00`
    *   **预测 b1**：拿 `PC=01` 和 `GBHR=00` 拼接，索引为 `0100`，查表发现是 `00`，Decoder 预测 b1 **不跳转**。
    *   **实际结果**：假设 b1 实际是 **跳转**。
    *   **更新硬件**：
        1.  更新 PHT：把索引 `0100` 处的计数器从 `00` 加 1，变成 `01`（弱跳转）。
        2.  更新 GBHR：将 `1` 移入，GBHR 变成 **`01`**。
2. **步骤 2：执行指令 b2**
    *   **当前状态**：GBHR = `01`
    *   **预测 b2**：拿 `PC=10` 和 `GBHR=01` 拼接，索引为 `1001`，查表发现是 `00`，预测 b2 **不跳转**。
    *   **实际结果**：假设 b2 实际也是 **跳转**。
    *   **更新硬件**：
        1.  更新 PHT：把索引 `1001` 处的计数器加 1，变成 `01`。
        2.  更新 GBHR：将 `1` 移入，GBHR 变成 **`11`**。
3. **步骤 3：执行指令 b3**
    *   **当前状态**：GBHR = `11`
    *   **预测 b3**：拿 `PC=11` 和 `GBHR=11` 拼接，索引为 `1111`，查表发现是 `00`。Decoder 预测 b3 **不跳转**。
    *   **实际结果**：根据 `aa=0, bb=0`，`aa != bb` 为假，b3 实际应该是 **不跳转**。
    *   **结果**：预测成功。
    *   **更新硬件（吃一堑长一智）**：
        1.  更新 PHT：把索引 `1111` 处的计数器**加 1**，从 `00` 变成 `01`（开始**倾向于跳转**）。
        2.  更新 GBHR：将 `0` 移入，GBHR 变成 **`10`**。

> 上述示例只演示了一次分支指令的迭代，还没有体现记录“全局”分支指令历史的优势。
> 不过，通过上面的分析，我们可以发现，最终虽然 b3 指令修改了其饱和计数器，但是也只是修改了 `index=1111` 这一个**局部**表项，它还有其他三个表项 `1100`, `1101`, `1110` 的饱和计数器依旧保持着 `00`——这直接体现了，b3 **在不同的全局历史下，未来可能有不同的预测结果**。

#### 3.3.4 Correlating Predictor 的缺陷

PHT 总容量达到：$n\times 2^{k+m}$！

如果：

- $k=10$，记录 1024 条分支指令；
- $m=16$，记录最近 16 条分支指令的结果；
- $n=2$，每个表项 2-bit 饱和计数器。

那么总容量就是：$2 \times 2^{10+16} = 2 \times 2^{26} = 134,217,728$ bits，约为 **16MB**。这在芯片上简直是灾难，会严重挤占 Cache 的面积，功耗也难以承受。

> Gshare Predictor 解决了这种功耗和面积爆炸的问题。

#### 3.3.5 Correlating Predictor 的实际预测效果

![alt text](assets/image-10.webp)

*   **深灰色（4096 entries, 2-bit）**：之前学的普通 2-bit 预测器，只记录自身历史。
*   **中灰色（Unlimited entries, 2-bit）**：无限大容量的普通预测器，不存在表项冲突。
*   **浅灰色（1024 entries, (2,2)）**：看 2 位全局历史、用 2-bit 计数器的预测器。**它的总容量较小**（大约只有 1KiB 级别）。

**显著的结论**：

观察 `eqntott`（误预测率从 18% 降到了 6%）和 `li`（从 10% 降到了 5%）等程序。**仅仅 1024 个表项的 (2,2) 预测器，准确率竟然吊打无限表项的普通 2-bit 预测器！**

> *这证明了：利用全局上下文带来的收益，远大于单纯砸钱（增加 SRAM 容量）。*

#### 3.3.6 Variants

通过之前的分析，我们实则看出 (m, n) Predictor 提出了一个通用框架：**两级预测器（Two-Level Predictor）**。

*   **1st level (第一级)**：负责产生“上下文”。是**全局历史**（Global History Register, GHR），还是**局部历史**（Local History Register, LHR）？
*   **2nd level (第二级)**：**PHT 表**，根据前面的“上下文”来查表预测。

但我们要怎么把 **分支指令的 PC** 和 **第一级产生的上下文（历史）** 结合起来去查 PHT 呢？这就有了下面三种不同的硬件实现方案：

![alt text](assets/image-11.webp)

##### (1) Gshare

*   **结构**：GR（全局历史寄存器）和 PC，两个信号进入一个 **XOR**，计算的结果作为 PHT 寻址的索引。
*   **解决了什么痛点**：如果我们用“拼接”，表的大小是 \(2^{m+n}\)。而 Gshare 把 PC 和 GR 做按位异或，**输出的地址位宽依然是 \(n\) 位**（**假设 PC 是 n 位，GR 也是 n 位**）。
*   **优势**：面积瞬间缩小，而且异或操作把 PC 和历史打散了，极大降低了不同 PC 之间发生“别名冲突”的概率。这是现代 CPU 非常常用的基础预测器。

##### (2) Gselect

*   **结构**：GR 和 PC 直接**拼接**在一起，形成 \(m+n\) 位的地址去查 PHT。即我们之前推演的 (m,n) 预测器的标准硬件实现。
*   **缺点**：**面积膨胀极快**。而且这种直接拼接的寻址方式，会导致拥有相同历史后缀的不同 PC 很容易映射到 PHT 的同一块区域，冲突率较高。

##### (3) Local, PAg

*   **结构**：它由两部分组成，
    *   `Per-addr BHR table`：索引是分支指令的 PC 低位，表项是**这条分支指令自己的局部历史（LHR），$k$ 位**。
    *   `Global PHT`：由全局共享的 PHT，索引是 `LHR` 的值，表项是一个 \(n\)-bit 的饱和计数器。
*   **工作原理**：
    1.  根据 `Addr(B)`（分支指令的 PC）去查 `Per-addr BHR table`。找到**当前分支指令自己的局部历史**。（比如 `b3` 自己过去几次跳没跳）。
    2.  拿出这个局部历史（k 位），去查右边的 `Global PHT`，得到跳转预测结果。
*   **为什么叫 PAg？** Per-address Global history。虽然名字里有 Global，但它的第一级实际上是用**每条指令各自的局部历史**。这在处理那些“只跟自己过去有关”的复杂循环时，效果极好。

!!! Example "PAg 工作示例"
    假设我们有两条分支指令，PC 地址分别是 `Addr_A` 和 `Addr_B`。
    设定第一级历史长度 \(k=2\)（记录最近 2 次的行为）。PHT 中每个表项是 2-bit 计数器（初始 `00` 强不跳转）。

    **场景：**

    *   `Addr_A` 是一个 `for` 循环，模式非常规律：**跳 → 跳 → 不跳** 循环。
    *   `Addr_B` 是一个 `if-else`，行为不规律。

    **步骤推演**：

    - **Step 1. 预测 `Addr_A`**：
        *   查第一级表，发现 `Addr_A` 的历史模式是 `11`（上次和上上次都是跳转）。
        *   把这个 `11` 作为索引，去查第二级 Global PHT。
        *   假设 PHT 中 `11` 对应的计数器是 `10`，于是预测：**跳转**。
        *   实际执行：`Addr_A` 跳转了。
        *   **更新**：
            1.  `Addr_A` 的第一级历史寄存器左移一位，最右边补入 `1`，变成 `11`（或者按移位规则变成 `11`）。
            2.  PHT 中索引 `11` 对应的计数器加一，变成 `11`。

    - **Step 2. 预测 `Addr_B`**：
        *   假设此时处理器正好执行到 `Addr_B`。查第一级表，发现 `Addr_B` 最近 2 次的历史也是 `11`。
        *   用 `11` 去查第二级 Global PHT。**注意，这里 `Addr_A` 和 `Addr_B` 共享了 PHT 的同一个表项！**
        *   刚刚 `Addr_A` 让 PHT 中 `11` 变成了 `11`，所以预测 `Addr_B` 也跳转。

    - **Step 3. 关键点（为什么叫 PAg）**：
        *   如果 `Addr_B` 实际上没跳转，那么第一级 `Addr_B` 的**局部历史会更新为 `10`**。
        *   下一次 `Addr_B` 再次执行时，查第一级得到 `10`，去查 PHT 的 `10` 索引，它就**不会因为刚才“模式为 11”的错误而继续犯错了**。

---

### 3.4 More about Global/Local Predictor

Global Predictor 和 Local Predictor 各自擅长捕捉不同类型的规律，这也是 Tournament Predictor 将两者结合的主要动机。

- Global Predictor（如 Gshare）：更擅长**利用不同分支之间的相关性**（Inter-Branch Correlation）。
- Local Predictor（如采用 LHR + PHT 的两级预测器）：更擅长识别**某条分支自身反复出现的执行模式**（Per-Branch Pattern），即使其他分支的行为不规律。

#### 3.4.1 Global Predictor: 捕捉不同分支之间的相关性

考虑如下案例：

```c
volatile int a = 0, b = 0;

// 假设 input[i] 是独立随机数，正数与非正数的概率各为 50%。
for (int i = 0; i < N; i++) {
    int x = input[i];

    if (x > 0)       // Branch B1
        a++;

    if (x <= 0)      // Branch B2
        b++;
}
```

一眼便能看出：**B1 和 B2 是互斥的**，即：若 B1 跳转/不跳转，那么 B2 一定不跳转/跳转。

1. **对于 Local Predictor**: 假设我们使用最普通的 2-bit BHT，那么 **B2 的预测只取决于其自身以往的 Taken / Not Taken 情况**。但由于 input[i] 随机，因此 B2 的历史结果也是随机的：`B2: T NT NT T T NT T NT ...`，不存在稳定规律，预测准确率约为 50%。即使使用 PAp 也无济于事。
2. **对于 Global Predictor**: 我们以 **(1, 2) Gselect Predictor** 为例：
    - 如果 B1 Taken，那么来到 B2 时，此时的 `GBHR = 1`，并且实际 B2 Not Taken，这一结果会**反复写入 PHT 的 B2 子表的 `index = 1` 处**；
    - 如果 B1 Not Taken，那么来到 B2 时，此时的 `GBHR = 0`，并且实际 B2 Taken，这一结果会**反复写入 PHT 的 B2 子表的 `index = 0` 处**；
    - 久而久之，B2 的 PHT 子表会形成一个稳定的模式：遇到 B2 分支时，**只要 `GHBR = 1` 就预测 Not Taken，`GBHR = 0` 就预测 Taken，最终 B2 的预测准确率可以达到 100%**。
  
这就是 Global Predictor 的强大之处：**分支本身的历史可能毫无规律，但其他分支的执行结果能够提供强预测信息**。

#### 3.4.2 Local Predictor: 捕捉某条分支自身的周期性模式

在给出 Local Predictor 的应用案例之前，我们先展开一下什么是 Local Predictor。

我们回到 PAg：PAg 中的三个字符分别代表：

- **P (Per-address)**: 第一级为每条静态分支维护独立的 Branch History Register（BHR / LHR）。
- **A (Adaptive)**: 采用两级自适应预测机制。
- **g (Global)**: 第二级 Pattern History Table（PHT）由所有分支共享。

事实上，有如下不同的组合：

| 架构 | 第一级 History | 第二级 PHT |
| --- | --- | --- |
| GAg |	全局共享 GHR | 全局共享 |
| PAg | 每条分支独立 LHR | 全局共享 |
| PAp | 每条分支独立 LHR | 每条分支独立 PHT |

因此，PAg 的准确定位应该是：**一种基于局部分支历史、但共享预测计数器资源的两级预测器**。

因此，虽然 PAg 仍被归于 Local Predictor，但是每条分支的最终预测结果还是会**受到其他分支的影响**。

> 例如，在 PAg 中，假设两条分支指令 B0 和 B1，每次执行到这两条分支指令是，LHR 都是 `101`，那么它们都会去**查 PHT 的同一个表项**（索引为 `101`）。如果 B0 在 `LHR = 101` 时通常 Taken，而 B1 在相同历史下通常 Not Taken，那么：
> 
> B0 执行时，会推动计数器向 Strongly Taken 变化；
> B1 执行时，又可能推动同一个计数器向 Strongly Not Taken 变化；
> 
> **两条分支反复更新同一表项，预测器就难以稳定学习 B0/B1 的规律**。这就是 **Destructive Aliasing（破坏性别名冲突）**。

而 PAp 不会存在这个问题：在 PAp 中，每条分支指令不仅有自己**独立的历史寄存器（第一级）**，而且还有自己**独立的 PHT 子表（第二级）**。这样，B0 和 B1 的预测结果就不会互相干扰。

现在，我们再来看适合 Local Predictor 的一个应用场景实例：

```c
volatile int sum = 0;

// 假设三个 noise 数组中的最低位相互独立，且均匀随机。
for (int i = 0; i < N; i++) {
    if ((i & 3) != 3)    // Branch B0
        sum += 1;

    if (noise1[i] & 1)   // Branch B1
        sum += 2;

    if (noise2[i] & 1)   // Branch B2
        sum += 4;

    if (noise3[i] & 1)   // Branch B3
        sum += 8;
}
```

对于 B0，它的执行结果具有严格的周期性：`T T T NT | T T T NT | ...`，因此**只要 Local Predictor 能够学习到这个 Pattern**，它就可以预测得非常准确。而 B1、B2、B3 则是随机的。

1. **对于 Global Predictor**：如果 GHR 长度比较短，例如只有 3 bit，那么**每次执行到 B0 时，GHR 中记录的大多是上一轮 B1、B2、B3 的随机执行结果**（具体取决于长度和循环分支）。因此，它无法有效识别 B0 自身的周期性。
2. **对于 Local Predictor**：**以 PAp 为例**，它只关心 B0 自身的历史结果，因此可以**很快学习到 B0 的周期性模式**。具体来说，我们同样假设 `LHR` 长度为 3：
    - 每次遇到 `LHR = 111`，实际结果是 Not Taken，写入PHT B0 子表的表项：`PHT[B0][111]=0`；
    - 每次遇到 `LHR = 110`，实际结果是 Taken，写入PHT B0 子表的表项；`PHT[B0][110]=1`；
    - 每次遇到 `LHR = 101`，实际结果是 Taken，写入PHT B0 子表的表项：`PHT[B0][101]=1`；
    - 每次遇到 `LHR = 011`，实际结果是 Taken，写入PHT B0 子表的表项：`PHT[B0][011]=1`。
    - 久而久之，B0 预测的准确率就会达到 100%，整个期间没有受到 B1、B2、B3 的随机行为干扰。

上述的效果是在 PAp 中实现的，但对于 PAg 来说不一定能达到这样的效果——它需要一个无关分支指令更少、更加干净的环境，或者增大 LHR 长度。

例如，如果我们采用 PAg 并且仍然固定 LHR 长度为 3，那么每次遇到 B0 指令时，LHR 中记录的历史虽然还是 B0 自身的历史，但是**访问的 Global PHT 中的表项很可能已经受到了 B1-B3 的污染**，也就是说：

- `B0` 关心 Global PHT 中 `index = 111, 110, 101, 011` 的预测结果
- `B1~B3` **也可能修改这些索引的结果**。

这叫做 **PHT Aliasing（表项别名冲突）**。

但是，这也**不意味着 PAg 一定没有用，或者说一定会受到无关分支指令的干扰**。这里最重要的不是 Global PHT 的全部表项，**而是 Global PHT 中，符合目标分支指令历史 Pattern 的表项**。

> 例如，在上述案例中，如果 B1-B3 分支的实际跳转结果不是完全随机的，而是倾向于避开 B0 关心的那几个 Pattern: `111, 110, 101, 011`，这样，B1-B3 在修改 Global PHT 时就可能倾向于少去修改 B0 关心的表项，从而降低对 B0 预测效果的影响。

!!! Question "PAg vs PAp"
    如果 PAg 经常收到其他分支指令的影响，那么为什么不全部采用 PAp，还要用 PAg？

    根本原因是 **Hardware Cost**。

    假设有 $2^{k}$ 条静态分支，每条分支使用 \(m\)-bit LHR，每个 PHT 表项采用 \(n\)-bit 饱和计数器。忽略 Tag、替换逻辑和其他辅助存储，理论上：

    | | PAg | PAp |
    | --- | --- | --- |
    | LHR | $2^{k}m$ bit | $2^{k}m$ bit |
    | PHT | $2^{m}n$ bit | $2^{k+m}n$ bit |

    PAp 的 PHT 开销会**随分支指令索引位数指数增长**，而 PAg 则只需要一个共享的 PHT。
                
    因此，**PAg 是一种以更小硬件成本获得局部模式预测能力的折中方案**。这也是它具有研究价值的原因。

### 3.5 Hybrid Branch Predictors

如果我们**即想要获得 Global Predictor 捕捉分支指令间关系的能力，又想要获得 Local Predictor 捕捉单条分支指令自身 Pattern 的能力**，又该如何做？

我们很难直接实现一块有如此智能分辨能力的 Predictor，既然如此，我们直接在 CPU 里**同时装下 Global Predictor 和 Local Predictor 不久完事了？！**

这便是 Tournament Predictor，在芯片里同时放两个预测器，再加一个“裁判（Selector）”，**动态决定当前该听谁的**。

#### 3.5.1 Tournament Predictor

Tournament: **用选择器组合多个预测器**。

- 为每一条分支指令准备一个“指标”，记录哪个预测器对它最准。（注意：这意味着选择器本身也是一张表）。
- 通过一个 2-bit 饱和计数器选择当前使用的预测器。只有当当前**最信任的预测器连续错两次，裁判才会“叛变”**，去相信另一个预测器。
- 希望在不同的上下文场景下，选出最合适的那个专家。

示例：

![alt text](assets/image-12.webp)

这个“裁判”就是一个包含 4 个状态的有限状态机：

- 椭圆代表状态，即当前选择相信哪个状态机以及相信程度
- 箭头上的标签 `a/b` 代表上一轮预测的结果：a 是 Predictor 1 的结果，b 是 Predictor 2 的结果。**1 代表预测正确，0 代表预测错误**。那么很自然，状态转移路径就应该服从如下规则：
    - `a/b = 1/0`: 沿着 Predictor 1 的方向转移状态
    - `a/b = 0/1`: 沿着 Predictor 2 的方向转移状态
    - `a/b = 1/1 或者 0/0`: 保持当前状态

**为什么要这样设计？**

**假设场景**：

- 程序 A 里有一个 `for(i=0; i<100; i++)` 循环。Local Predictor 靠着追踪自己的历史，预测得完美无缺，Global Predictor 因为被其他分支干扰，经常出错。
    - 裁判行为：对于这条指令，选择器会**很快倒向 Local Predictor，并把状态锁定在“强烈信任 Local”**。
- 程序 B 里有一段复杂的 `if-else` 依赖。Global Predictor 如鱼得水，Local Predictor 完全找不到规律。
    - 裁判行为：选择器会**倒向 Global Predictor**。

**代价就是极其昂贵**。

- Area：不仅要维护 **Local 的 BHR 表 + Local 的 PHT**，还要维护 **Global 的 GHR + Global 的 PHT**，最后还要加上**一张庞大的 Choice PHT**。
- Power：每个周期，**两个预测器同时在计算**，Choice 表也在读。
- Latency：**多了一级查表逻辑**（先查裁判表，再选专家的结果，或者两个专家并行算，最后由裁判 MUX 选）。

但是现代 CPU 仍然都在用，因为分支预测失败带来的流水线 Flush 代价实在太大了（动辄十几个甚至几十个周期），如果能把准确率从 90% 提升到 95%，用几百万个晶体管换回 5% 的性能提升，在架构师眼里是绝对划算的买卖。

#### 3.5.2 Example: Alpha 21264

Alpha 21264（诞生于 1998 年）是计算机体系结构教科书上绕不开的神U。它的分支预测器极其豪华且经典。下图其中的 Tournament Predictor：

![alt text](assets/image-13.webp)

> 引用自: R. E. Kessler, E. J. McLellan and D. A. Webb, "The Alpha 21264 microprocessor architecture," Proceedings International Conference on Computer Design. VLSI in Computers and Processors (Cat. No.98CB36273), Austin, TX, USA, 1998, pp. 90-95, 



我们逐一拆解：

1. **选择器**
    *   **硬件配置**：4K（4096）个表项，每个是 **2-bit 饱和计数器**。
    *   **作用**：用 PC 的低位（**共 12 位**）去索引。记录对于某条特定的分支指令，到底该听 Global 的还是 Local 的。
2. **Global predictor**
    *   **第一级 GBHR**：长度 12 位，记录最近 12 条分支的历史
    *   **第二级 PHT**：4K 表项，每个 **2-bit** 计数器。这里的 4K 个表项的索引位数为 12，**刚好对应分支指令 PC 的低 12 位**。
    *   **特点**：这就是我们之前学的Correlating Predictor（本质上是 Gselect/Gshare 的变体），极其擅长捕捉跨指令的复杂逻辑。
3. **Local predictor**
    *   **第一级 LHR**：1K 个表项，对应 1024 条分支指令槽位。每个表项存 10-bit。这 10-bit 记录了这条指令**最近 10 次**的跳转结果。
    *   **第二级 PHT**：**1K 表项（对应 LHR 中表记录 10 位历史），每个表项是 3-bit 饱和计数器**。用上面那 10-bit 的历史当索引去查表，得出最终的局部预测结果。
    *   **细节**：为什么这里是 **3-bit** 而不是 2-bit？因为引入 10 位历史后，状态空间极大，3-bit 计数器（有 8 个状态）能提供更强的“滞后性”和更高的置信度，避免偶尔的噪音导致预测翻转。

这一 Tournament Predictor 的硬件开销高达 29K bits:

*   Chooser：\(4K \times 2 = 8K\) bits
*   Global Predictor：\(4K \times 2 = 8K\) bits
*   Local Predictor/LHR：\(1K \times 10 = 10K\) bits
*   Local Predictor/PHT：\(1K \times 3 = 3K\) bits
*   **总计 = 29K bits**。通常 SRAM 的每 bit 大约是 6 个晶体管。\(29K \times 6 \approx 174,000\)。因此开销大约是 **180K 晶体管**。在 1998 年的工艺下，这已经是一个**相当可观的面积了**，但就是如此多的资源开销换来了性能提升。

#### 3.5.3 Peformance

![alt text](assets/image-14.webp)

- Local 2-bit predictors：传统的局部预测器。无论怎么增加容量，错误率死死卡在 ~7%。这就是我们前面说的：**算法不行，堆硬件没用**。
- Correlating predictors：错误率降到了 ~3.5%，效果显著，但也很快遇到了瓶颈。
- Tournament predictors：错误率进一步降到了 ~2.5%，它**比相关预测器又降低了近 30% 的绝对错误率**！

> 注：**饱和效应（Saturation）**：X轴在 32 到 128 之间时，所有预测器的错误率曲线都变得平缓了。这意味着单纯做大 PHT 表的收益递减极快。

#### 3.5.4 TAGE Predictor

结构示例：

![alt text](assets/image-15.webp)

几乎所有的高性能 CPU（如 Intel Core 系列、AMD Zen 系列、ARM Cortex-A/X 系列）都在使用它或它的变体。

1. **GE：Geometric history**
    *   **痛点**：之前的预测器通常只用**一个固定长度**的全局历史（比如最近 12 次）。但程序的行为是复杂的，有些分支只受最近 2 次影响，有些分支可能受最近 50 次影响。如果统一用同一个长度，注定无法兼顾。
    *   **TAGE 的解法**：同时使用**多种不同长度**的历史。Slide 里写了 `(1, 2, 4, 8, ...)`，这就是几何级数。
        *  `h[0:L(1)]` 代表长度 L1 的历史（比如 1 位）。
        *  `h[0:L(2)]` 代表长度 L2 的历史（比如 2 位）。
        *   一直到 `h[0:L(4)]` 代表极长的历史（比如 64 位甚至几百位）。
    *   **意义**：使得 Predictor 同时拥有短期、中期、长期记忆。**长历史表能捕捉极远距离的相关性（比如大循环），短历史表能适应局部的快速变化。**
2. **TA：Tag**
    *   **痛点**：Gshare 的 PHT, PAg 的 LHR / PHT 都是**共享表**，不同分支指令可能会**映射到同一个表项，导致冲突**。
    *   **TAGE 的解法**：引入 **Tag（标签）**。看图里的每个表项，不再是只有 `pred`（2-bit 预测器），还多了一个 `tag` 字段。类似 Cache 中的 Tag，通过比较检查查出来的 Tag 和算出来的 Tag 是否一致。
        *   如果一致，说明“命中”，这个表项才可用；
        *   不一致说明被别的分支挤占了，不能用。
3. **Usefulness counter**
    *   **痛点**：虽然我们有了长短不同的历史表，但当前这条分支**到底该听长历史的还是短历史的**？
    *   **TAGE 的解法**：每个表项都有一个 `u` 计数器（通常是 2-bit 或 3-bit）。它不是用来预测跳转的，而是**记录“这个表项提供正确预测的次数”**。只有当预测准确时，`u` 值才会增加；如果预测错误，`u` 就会减小。

**硬件工作原理**

看图底部，预测过程其实是一个 **“从长到短、逐级兜底”** 的级联过程：

1.  **T0 (Base Predictor)**：最底层的保底预测器。通常就是一个普通的 2-bit BHT，只用 PC 索引。它的容量很大，保证哪怕上面的高级表全失效，也有个基础预测。
2.  **T1, T2, T3, T4 (Tagged Tables)**：带有 Tag 的历史表。T1 看短历史，T4 看极长的历史。
3.  **预测时的级联逻辑（从图底部的 MUX 看）**：
    *   当一条指令进来，所有的表 T1-T4 **同时并行查询**。
    *   硬件会**优先选择最长历史（T4）中 Tag 匹配且 `u` 计数器大于阈值的表项**的结果作为最终输出。
    *   如果 T4 没有命中（Tag 对不上），或者 T4 的 `u` 很低（说明它最近一致预测出错，不可信），就退而求其次，看 T3 的结果。
    *   以此类推，如果 T1-T4 都没有命中，最后就用最底层的 T0 给出预测。

TAGE Predictor 优点在于用 Tag 精准过滤冲突，用“几何级数历史”覆盖各种场景，用“U 计数器”动态决定信任等级。缺点在于表项开销过多，硬件复杂度高，耗费功耗和面积。此外，PC 和历史需要经过复杂的 Hash 函数（通常由异或网络组成），然后并行查 5 张 SRAM 表，最后还要做 Tag 比较和多路选择，组合逻辑路径较长，延迟也高，因此通常需要被切成 2 个甚至 3 个流水线周期来完成预测。


### 3.6 Branch Target Prediction

对于分支指令跳转“方向（Taken/NT）”的预测（比如 BHT、TAGE），**通常在 IF 阶段并行进行**。但是即便有了 Branch Predictor，即便其预测准确率是 100%，如果我们在 IF 阶段不知道下一条指令的地址，仍然会 Flush 一个周期。看如下示例：

我们以 RISC-V 经典五级流水线为例，分支判定在 ID 阶段执行。

- **如果没有任何 Branch Prediction 单元**，分支指令正确跳转结果和跳转地址要在 ID 阶段才能计算得出，那么一旦计算得出需要跳转，必须 Flush 掉在 IF 阶段已经取指好的指令。
- **如果我们实现了 Branch Prediction**：那么在 IF 阶段我们就可以拿到分支指令的地址，从而**通过 Branch Predictor 预测出跳转结果**。但是：
    - 此时拿到的，**只有分支指令的 PC，而不是分支指令的具体内容**。
    - 即便我们通过 I-Cache 或者 Memory 在当前周期获取了分支指令的内容，也**没有时间在这里做一个 Decode 解码跳转地址——组合逻辑路径太长，因为时钟频率会暴跌**。
    - 更何况，我们甚至都**无法得知当前周期拿到的这个 PC 对应的指令是不是一条分支指令**。
    
    因此，分支判定只能放在 ID 阶段来做，目的地址的跳转最早也只能在 ID 阶段获取。这样的话，一旦在分支指令的 ID 阶段判定是跳转，**就会 Flush 掉 IF 阶段已经取指的指令**，造成 1 个周期的浪费。


#### 3.6.1 Branch Target Buffer (BTB)

**BTB 本质上就是一个目标地址的 Cache（Cache of target addresses）**，由 IF 阶段的 **PC** 进行索引。

![alt text](assets/image-16.webp)

其硬件结构如下：

1.  **索引**：PC 中除了对齐 offset 外的低位区段。（*现代 CPU 中，通常还会用 XOR Hash 等机制减少冲突*）
2.  **表项内容**：
    *   **Valid**：当前表项是否有效
    *   **Tag**：用来验证查到的这一行到底是不是属于当前的 PC。通常是 PC 的高位剩余部分。
    *   **Predicted PC（预测的目标地址）**：如果跳，跳去哪里。
    *   其他可选

    > 以上只是一个直接映射的简单例子，实际 BTB 也可以采用 Set-Associative 或 Fully Associative 结构。

3.  **比较器**：
    *   如果 **Yes（Tag 匹配且命中）**：输出 `Predicted PC`，下一个周期直接去那里取指。
    *   如果 **No（未命中或 Tag 不匹配）**：输出 `PC + 4`（正常顺序取指）。
  

#### 3.6.2 BTB Workflow

##### 冷启动与分支预测器训练

假设复位后：`BTB[0...255].valid = 0`，所有表项都是无效的。Direction Predictor 也没有任何训练信息。

当第一条分支指令：`beq x1, x2, TARGET` (`PC = 0x1000`) 进入 IF 阶段时：

- I-Cache 根据 `PC=0x1000` 取指；
- BTB 根据 `PC=0x1000` 查表，发现 Miss；
- Direction Predictor 可以给出一个预测位（可能也是随机的），但 BTB **无法提供目标地址**；
- 因此，简化设计采用 `PC+4` 作为下一条取指地址。

**此时 IF 阶段不知道当前指令究竟是不是分支**。真正的分支身份需要在指令译码后才能确定。

**问题是：ID 阶段如何告诉 BTB**？

假设指令在下一周期进入 ID：

```
IF/ID.instruction = beq x1, x2, TARGET
IF/ID.pc          = 0x1000
```

ID 阶段完成以下工作：

1. Decoder 识别 opcode，发现这是 B-type 条件分支。
2. Register File 读取 `x1` 和 `x2`。
3. Branch Comparator 判断实际 Taken / Not Taken。
4. Immediate Generator 产生 B-type 分支偏移量。
5. Branch Target Adder 计算 `0x1000 + imm`。

因此，ID 阶段能够产生的信息包含：

- 当前指令是否是分支指令
- 分支指令的类型
- 实际是否跳转
- 实际跳转的目的地址

由此可以形成一个 **Branch Resolution / Predictor Update Interface**：

```
ID / Branch Resolution
    |
    +-- actual_taken
    +-- actual_target
    +-- branch_pc
    +-- branch_type
    |
    v
BTB Update Logic
    |
    +-- write_enable
    +-- write_index
    +-- write_tag
    +-- write_target
    +-- write_branch_type
```

如果 B 实际 Taken，且需要将它添加进 BTB，就可以根据 `branch_pc` 生成写索引、写 Tag，并将 `actual_target` 写入表项。

另外，BTB **不一定必须等到分支执行 Taken 才能分配表项。可以选择在首次识别分支时分配**，也可以只为实际 Taken 的分支分配。这**取决于具体设计策略**。

那么，问题又来了：

**更新 BTB 是否要求存在一段 ID → IF 的超长组合路径？**

事实上：`ID 阶段生成当前分支指令跳转信息 -> BTB 更新` 并不需要在一个时钟周期内完成。

这条路径完全可以通过寄存器切分。

例如，ID 在某周期得到实际结果，**周期末将更新信息锁存**，**后续周期**通过 BTB 的写端口更新预测状态。

这意味着我们可以实现 Read/Write Port 分开的 BTB SRAM：

- BTB Read Port 服务于当前 IF 的预测查询。
- BTB Write Port 接收先前已解析分支的训练信息。

> 如果 BTB 使用单端口 SRAM，则还需要处理读写端口竞争、更新排队或旁路问题——这些属于额外的结构设计。


##### 完整案例：一条分支从 BTB Miss 到成功预测

考虑：

```
// PC = 0x1000
beq x1, x2, TARGET

// PC = 0x1004
add x3, x4, x5

...

// TARGET = 0x2000
sub x6, x7, x8
```

假设 `x1 == x2`，实际应该跳转到 `0x2000`，且初始 BTB 没有这条分支的记录。

**第一次执行：BTB Miss**

| 周期 | IF 阶段 | ID 阶段 | 关键事件 |
| --- | -------------- | -------------- | ------------------------------ |
| CC1 | `beq @ 0x1000` | 前一条指令 | BTB Miss，Next PC 取 `0x1004` |
| CC2 | `add @ 0x1004` | `beq @ 0x1000` | ID 判定 Taken，计算 Target=`0x2000` |
| CC3 | `sub @ 0x2000` | Bubble | PC Redirect 生效，重新沿正确路径取指 |
| CC4 | `0x2004` 的指令 | `sub @ 0x2000` | 正常流水线执行 |

在 CC2 中：

- `add @ 0x1004` 已经处于 IF 阶段。
- ID 发现应该跳转到 `0x2000`。
- 因此 `add` 是错误路径指令，必须 Flush。
- 周期末更新 PC，使 CC3 从 `0x2000` 取指。

假设 ID 重定向能够在本周期末生效，则产生 **1 个无效指令槽位**。

与此同时，CC3 周期，BTB 可以学习：

```
Index  = PC[9:2]
Tag    = PC[31:10]
Target = 0x2000
Valid  = 1
```

这就是 BTB 从冷启动开始学习分支的完整过程。

**第二次执行：BTB Hit，预测正确**

假设方向预测器预测 Taken，BTB 也已经记录正确目标。

| 周期 | IF 阶段 | ID 阶段 | 关键事件 |
| --- | -------------- | -------------- | ----------------------------------- |
| CC1 | `beq @ 0x1000` | 前一条指令 | BTB Hit，方向预测 Taken，Next PC=`0x2000` |
| CC2 | `sub @ 0x2000` | `beq @ 0x1000` | ID 判定 Taken，验证预测正确 |
| CC3 | `0x2004` 的指令 | `sub @ 0x2000` | 正常执行 |

对比前一个例子，关键差别在 CC2。

第一次执行时，CC2 还在取错误路径的 `add`；第二次执行时，CC2 已经在取正确路径的 `sub`。

**BTB 的价值就在于把目标地址的获取从 ID 提前到 IF，使下一周期能够直接沿正确路径取指。**

#### 3.6.3 IF Stage Workflow

本节探讨一个问题：在 IF 阶段，I-Cache、Branch Predictor 与 BTB 如何协同工作？

事实上：

IF 阶段，**I-Cache 查询、Direction Predictor 查询、BTB 查询都可以使用当前 PC 作为起点，并行发起**。

因为 Direction Predictor 和 BTB 都是预测结构，它们不必等 I-Cache 返回指令，也不必等 Decoder 确定当前是不是分支。

---

##### 路径 A: I-Cache 

![IF I-Cache Path](assets/if_i_cache_path.d2){layout="tala"}

这是正常取指数据通路。假设 I-Cache Hit 且数据在本周期内返回，指令会在周期末写入 IF/ID 流水线寄存器。

---

##### 路径 B: Direction Predictor

这里我们以 Tournament Predictor 为例，假设它由一个 Global Predictor 和一个 Local Predictor 组成。

![IF Direction Predictor Path](assets/if_branch_prediction_path.d2){layout="tala"}

这里可以发现：

- Global Predictor 和 Local Predictor 的查询可以并行进行。
- Chooser 本身也可以并行查询。
- 最后需要根据 Chooser 的输出选择其中一个预测结果。

但 Local Predictor 内部可能需要先查 LHR，再用 LHR 查 PHT。对于 TAGE，也需要访问不同历史长度的预测表，再进行 Tag 匹配和候选选择。

因此，Direction Predictor 的不同子模块不一定全部并行，**最终预测方向也不一定能在一个时钟周期内产生**。

这就是复杂预测器可能需要多级流水化的原因。

---

##### 路径 C: BTB

![IF BTB Path](assets/if_btb_path.d2){layout="tala"}

---

针对独立 Direction Predictor + BTB、BTB Miss 默认顺序取指的策略，上述 Branch Predictor + BTB 对不同情况的处理总结如下：

| 方向预测 | BTB | 实际跳转结果 | IF / ID 的处理 |
| ------- | ---------- | ---- | ---------------------------------------- |
| NT | Miss | NT | 顺序取指正确，无须 Redirect |
| NT | Hit | NT | 忽略 BTB Target，顺序取指 |
| NT | Hit / Miss | T | 预测方向错误；ID Redirect 到真实 Target，Flush 错误路径 |
| T | Hit，目标正确 | T | 预测完全正确，不需要 Flush |
| T | Hit | NT | 预测方向错误；ID Redirect 到顺序 PC，Flush |
| T | Miss | T | 缺少目标地址；按默认策略先顺序取指，ID 再 Redirect |
| T | Miss | NT | **方向预测错误，但实际取指路径正确，无须 Flush** |
| T | Hit，目标错误 | T | 方向正确但目标错误；ID Redirect 并修正 BTB Target |

而 IF 中，Next PC 的选择来源至少包含如下三项：

- 顺序递增
- Branch Predictor + BTB Target
- ID 阶段转发到的 Redirect Target（**最高优先级**）

此外，上述表格中比较有意思的一项就是：

- 方向预测：Taken
- 实际跳转结果：Not Taken
- BTB: Miss

虽然方向预测错了，但是 **BTB 这家伙没有把准确的跳转地址吐出来**，因此 IF 阶段默认顺序取指的结果**恰好是正确**的——这种情况下，也无需 Flush。**这就是为什么 Direction Misprediction 不一定意味着 Fetch-Path Misprediction**。

> 注：要实现这一点，还需要在 IF 阶段增加一段比较逻辑，比较 ID 阶段转发过来的正确地址是否与上一个周期 IF 预测出的地址一致，**如果不一致，就需要 Flush 并且继续取指**。

此外，在现代高性能 CPU 中，Tournament / TAGE 的逻辑越来越复杂，IF 阶段不一定能够在一个周期内同时完成 I-Cache、BTB 和 Predictor 的全部查询。

设想上述 IF 阶段的关键路径：

$$PC.\text{Q 端} \rightarrow BTB/BP\rightarrow NextPC\ MUX \rightarrow PC.\text{D 端}$$

如果方向预测器采用 TAGE，**包含大量 SRAM 访问、Tag 比较和预测选择**，那么这条路径可能很长。即使各个模块的初始查询并行进行，最终 Next-PC Selection 仍然需要等待预测器和 BTB 的结果。

因此，实际 CPU **可能采用多级前端流水线，或者将预测器分成两级**。


#### 3.6.4 Branch Folding

通过之前的分析，我们有了 BTB，它能在 IF 阶段直接吐出目标地址。然后硬件还是得拿着这个 Target PC 去 I-Cache 里取指。**哪怕 I-Cache 100% 命中，这个查表、拿数据的过程依然会消耗时间**。在极高频的现代 CPU 里，这宝贵的零点几纳秒（比如 1 个周期）也是巨大的浪费。

因此人们产生了一个疯狂想法就是：**既然查 I-Cache 那么慢，那我为什么不直接把目标指令内容本身存进 BTB 呢**？

这就是 **Branch Folding（分支折叠）** 技术。

> 为什么叫“折叠”：因为直接在 BTB 里拿到了目标指令，相当于把原本“算目标地址 → 去 I-Cache 取指”这两个步骤，“折叠”成了一个步骤。

这样带来的**好处**有：

- Eliminate the target instruction fetch time：**消除了目标指令的取指时间**。因为指令直接从 BTB 的 SRAM 里拿出来了，绕过了 I-Cache。
- Enable larger branch-target buffer：因为把这部分逻辑和 I-Cache 剥离了（或者说利用了 I-Cache 的延迟），我们可以**把 BTB 做得更大，而不会拖慢取指**。

**缺点**也很明显：

- **面积和功耗膨胀**：在 RISC-V/MIPS 中，一条指令至少是 32 bits。BTB 里存一个目标 PC 可能只需要 20-30 bits（高位不用存全）。如果每个 BTB 表项都塞一个 32-bit 的指令，BTB 的面积会迅速膨胀，查表的功耗也会剧增。
- **适用场景受限**：
    - **无条件分支**（如 RISC-V 的 `JAL`）：天生完美适用，因为只要查到了，绝对是要跳的，直接给出指令就行了。
    - **容易测试的条件分支**：比如 `if (x == 0)`，如果 `x` 的值刚好在寄存器里，硬件可以光速比对完，决定是否使用 BTB 里的指令。如果是复杂的条件（需要读内存、等前面长延迟指令），硬件就**不能盲目执行 BTB 里的指令**。 

### 3.7 Call/Return Address Predictor

#### 3.7.1 嵌套函数调用的软件处理手段

以 RISC-V 为例，这里涉及到两个重要寄存器：

- **ra(Return Address)**：返回地址寄存器
    - 映射为 RISC-V 架构的 `x1` 寄存器。
    - **使命**：专门用来记录“当函数执行完后，该回到哪里去”。
    - **工作原理**：
        1. 当 CPU 执行一条 Call 指令（比如 `jal` 或者 `jalr`）去调用某个函数时，硬件会自动把**当前指令的下一条指令的地址（PC+4）存入 `ra` 寄存器**，然后再跳转到函数入口。
        2. 当函数执行完毕，遇到 Ret 指令（在 RISC-V 中就是 `jalr x0, 0(ra)`）时，硬件就会**读取 ra 寄存器的值，并跳回那个地址继续执行**。
- **sp(Stack Pointer)**：栈指针寄存器
    - 映射为 RISC-V 架构的 `x2` 寄存器。
    - **使命**：栈指针。永远指向当前栈顶的位置。
    - **工作原理**：如果想在内存里开辟空间（比如存几个局部变量），就要把 `sp` **减去一个数值**（因为 RISC-V 的栈是由高地址向低地址生长的）。用完后，再把 `sp` 加回去。

在进行函数调用（尤其是嵌套函数调用）时，关于这两个寄存器，最重要的行为是（例如我们要调用函数 A）：

1. **将 `ra` 压入栈中**，因为当前段很可能也在一个函数中， `ra` 很可能保存着上级函数的返回地址。
    - RISC-V 中通常体现为：`sw x1, n(sp)`，其中 n 是一个偏移量，表示在栈中开辟的空间大小。**而且对 32 位指令来说，n 不一定刚好为 4** ，因为开辟的这一部分栈还有可能需要保存一些“**保存寄存器**”用作函数参数。  
2. 将函数 A 的返回地址（`pc+4`）保存进入 `ra` 中
    - RISC-V 中通常体现为：`jal x1, A`，这条指令会把当前指令的下一条指令地址（`pc+4`）写入 `x1`（即 `ra`），然后**跳转到函数 A 的入口**。

> 上述过程详细展开可参见体系结构基础课程笔记：[RISC-V ISA](../../processors/isa/index.md#十一过程调用procedure-calling与函数栈)

上面提到的 `ra` 寄存器和 `sp` 内存栈，是属于**软件执行的绝对正确路径**。它 100% 不会出错，但**代价是：慢**。去内存里读写，哪怕是 L1 Cache，都需要好几个时钟周期。如果在 IF 阶段碰到一个 `Ret` / `jalr x0, 0(x1)` 指令，硬件**没法立刻知道到底要跳回哪里，只能停下来等 ID 阶段读 ra 或者等 EX 阶段读内存**。

分支指令是跳转，函数返回也是跳转！**既然我们能够为分支指令创建 Branch Predictor 和 BTB 这样复杂的预测器，那么为什么我们不能也在 IF 对函数返回的目的地址做预测呢**？

但是，为函数返回做预测不如普通分支指令那样简单直接暴力，见下。

#### 3.7.2 跳转指令的类型

- **条件分支（beq/bne）**：**目标地址固定**（PC+Offset），BTB 正常处理。例如：`beq x1, x2, A`。
- **函数调用（Call/JAL）**：例如：`jal x1, A`。虽然它是无条件跳转，但目标地址也是固定的（即**要调用的那个函数在内存里的固定入口**）。只要 PC 查 BTB 命中，直接正常输出目标地址。
- **函数返回（Return/JALR）**: BTB 无法处理的情况！因为同一个函数会**被多个地方调用**，同样的**返回指令在不同位置会用不同的返回地址**。更直白的说：`ret` 在 RISC-V 中其实就是：`jalr x0, 0(x1)`，其中 `x1`（即 `ra`）的值是**动态变化的**。BTB 无法预测这个值，因为**它不是固定的 PC+Offset，而是寄存器里的内容**。

对于“函数返回”这种跳转目的地址取决于指令/寄存器具体内容的情况，BTB 无法处理，我们必须在 IF 中实现一块专门的电路进行处理。

这就是下面的 RAS。


#### 3.7.3 Return Address Stack (RAS)

既然函数调用的顺序天然符合“**后进先出（LIFO）**”，为什么不在硬件里造一个微型栈呢？这就是 **RAS(Return Address Stack，返回地址栈)**，同样位于 IF 阶段。

而且，**这个栈的工作原理极其简单**：

- **遇到 Call 指令**：硬件计算 PC + 4（即 Call 指令**下一条指令的地址**），并把 **Push** 进入 RAS 的栈顶。
    
    > 同时，Call 指令本身需要跳转，它**自己的目的地址依旧根据 BTB 预测出来**。

- **遇到 Return 指令**：硬件直接把 RAS **栈顶的地址弹出**（**Pop**），作为**预测的跳转目标**，继续去取指。

#### 3.7.4 Some Questions

> 如下讨论以 RISC-V 指令集为例，分支判定在 ID 阶段执行，IF 阶段并行执行：I-Cache, Branch Direction Predictor 和 BTB。

##### RAS 如何与正常 JALR 执行机制兼容？

- 如果没有 RAS 这一预测结构，我们需要在 `ret` 指令的 ID 阶段才能得知跳转目标地址，因此必须 Flush 掉此时 IF 取出来的指令并且在重新取指，这会存在一个周期的 Bubble。
- 如果我们实现了 RAS ，可以提前在 `ret` 指令仍然在 IF 阶段的时候预测出正确的目标指令地址，从而无需 Flush 一个周期。但是也**需要一块硬件电路将 ret 指令在 ID 阶段解码出的正确的目标地址与预测出的地址做比对**，如果一致则无需 Flush；**如果由于特殊原因不一致，那么还是需要 Flush 一个周期**。

也就是说，正常的 Ret 处理以及 RAS 的预测机制是需要同时存在的，**RAS 只是为了减少 Flush 的概率**，而不是完全替代原有的机制。

而上述提到的导致“正确地址”与“预测地址”不一致的“特殊原因”，其中一个就是：**“RAS 容量有限，发生 Overflow / Underflow”**。这一点可以由下文解释。

##### RAS 容量满了怎么办？

例如 RAS 发生 Overflow 的情况：

假设 RAS 只有四个表项：RAS Depth = 4

```
Entry 3 : Return Address D  <- Top
Entry 2 : Return Address C
Entry 1 : Return Address B
Entry 0 : Return Address A
```

此时又遇到一个 `Call`，需要 Push Return Address `E`。

**策略 A：Circular Stack，覆盖最旧表项**

使用环形结构，继续 Push：

```
Entry 0 : Return Address E  <- New Top
Entry 1 : Return Address B
Entry 2 : Return Address C
Entry 3 : Return Address D
```

**原来的 Return Address A 被覆盖**。

这样可以**确保最近四层函数调用的返回地址仍然保留**。

当函数逐层返回：

```
E -> 正确
D -> 正确
C -> 正确
B -> 正确
A -> 可能预测错误
```

超过容量的旧调用历史已经丢失，因此较**深层函数返回之后，可能出现 RAS Underflow 或 Stale Entry**。这个时候就会出现所谓的“正确地址”与“预测地址”不一致的情况，因为“预测地址”早已不存在于 RAS 中了。

**策略 B：禁用部分 RAS 预测或停止分配**

另一种方案是在容量即将耗尽时，暂停使用 RAS 对相关 Return 进行预测，必要时改为 BTB 或正常 ID 阶段解析。

**RAS 为空时又怎么办？**

如果遇到 Return，但 RAS 没有有效表项，这就是 RAS Underflow。

一种简单的处理策略：

- 如果 BTB 中有，就用 BTB 的预测地址，当然**也需要在 ID 阶段做比对**；
- 如果 BTB 也没有，直接取指：`PC + 4`，等待 Flush。

这些都是微架构策略，并非 ISA 强制规定。

需要注意：BTB 即使对 Return 不能始终准确预测，也**不意味着它完全不能预测 Return**。假如**同一条 `ret` 连续多次返回相同 Call Site**，BTB 记录的历史 Target 仍然可能正确。只有当实际目标发生变化时，BTB 才容易失效，而 RAS 对符合 LIFO 规律的多个 Call Site 更有优势。

**因此，RAS 是对 BTB 的增强，并不是对 BTB 的完全替代**。

##### 硬件如何知道当前指令是 Call / Return？

1. IF 阶段还没拿到指令，怎么判断它是 Call / Return？
    - 解决方法之一就是：BTB 的表项除了存储 Target Address，还**可以存储 Branch Type**。对于已经训练过的指令，IF 阶段只需要**用 PC 查询 BTB**，就可以得知这条指令是否是：`call` / `ret`。
2. **冷启动时**，BTB 还不知道它是 Call，怎么办？
    - 采用之前普通分支指令那样的策略：从 ID 阶段转发的结果学习 Branch Tpye, Branch Target, Branch Direction 等信息，更新 BTB 表项。下一次遇到同一条指令时，IF 阶段就可以直接从 BTB 得知它是 Call / Return。**因此，BTB 需要学习 `Call`/`Return` 的指令类型，但 RAS 本身并不需要像 BHT 那样训练一个预测计数器**。

### 3.8 Alternative Techniques for Branches

前面的 **BHT / Correlating / TAGE / BTB / RAS**，本质上都属于同一种思路——**“单路径投机（Single-path Speculation）”**：只猜一条最有可能的路径往下取指和执行，目标是将预测准确率从 85% 无限逼近 99%。

但现实中总有一些分支极难预测（例如依赖于随机输入数据的 `if` 语句，准确率可能只有 50% 左右）。当单路径预测遇到瓶颈时，人们提出了另外两种“不靠猜”的思路：

1. **Fetch Both Targets**：硬件上“我全都要”，把两条路都取出来备着，**降低预测失败的惩罚**。
2. **Eliminate the Branch**：软硬件协同，干脆把分支指令删掉，**从根源上消灭预测失败**。

#### 3.8.1 Fetch Both Targets

**Fetch Both Targets** 的思路是：遇到分支时，**同时把 Target 和 Fall-through 两条路径的指令都从 I-Cache 取出来**，放进独立的指令缓冲器（Instruction Buffer）里，然后先按预测的方向往后端发射执行。

**好处：Reduces the misprediction penalty**。一旦后续在执行阶段发现分支预测错了，**正确路径的指令其实早就在 Buffer 里待命了**！CPU 不需要重新访问 I-Cache，也不需要重新等待取指阶段的流水线延迟，直接切换缓冲器就能继续译码执行，大大缩短了预测错误的惩罚周期。

##### 为什么现代 CPU 很少采用？

* **Requires lots of I-cache bandwidth**：每个分支都要**取两倍的指令流**。更糟糕的是，如果在取完第一条路之前**又遇到了下一个分支**，路径数量会按 $2^n$ 指数级膨胀，前端带宽根本承受不住。
* **A dual-ported instruction cache**：两条路径的地址在内存中是不连续的，要想在同一个周期读取两块不同地址的指令，普通的单端口 6T SRAM 做不到，必须用**真双端口 SRAM（Dual-ported SRAM，如 8T 单元）**。而双端口会导致 SRAM 单元面积、位线/字线电容、漏电和动态功耗急剧增加，同时**直接拉长 L1 I-Cache 的访问延迟**。
* **Requires independent bank accessing**：为了避免真双端口 SRAM 的面积爆炸，工程上常把 Cache 切分成多个独立的 Bank，让两个地址去读不同的 Bank。但这会增加地址译码和 Crossbar 的仲裁逻辑；而且一旦两条路径恰好映射到了同一个 Bank，还是得堵住，无法同时取指。
* **Wide cache-to-pipeline buses**：从 I-Cache 到译码器/缓冲区的片内**金属互连线宽必须翻倍**，在后端物理设计中会造成严重的布线拥塞和翻转功耗。

#### 3.8.2 Eliminate the Branch

> **Predicated execution**（谓词执行） or **If-conversion**。

观察如下代码转换：

![alt text](assets/image-17.webp)

* **转换前（左图，传统控制流）**：
  程序里有明显的 `if - then - else - exit` 结构。比较指令 `cmp(r2, 0)` 产生结果后，靠条件跳转 `P2 jmp else` 来决定下一条执行 `inst 3, 4` 还是 `inst 5, 6`。

* **转换后（右图，If-conversion 谓词执行）**：
    - 编译器直接把两句跳转指令（`P2 jmp else` 和 `jmp Exit`）**删掉了**，让所有代码排成一条没有跳转的直线。
    - 同时，比较指令会设置一对互补的 1-bit **谓词寄存器（Predicate Registers）** `P1` 和 `P2`（比如条件为真时 `P1=1, P2=0`，为假时 `P1=0, P2=1`）。
    - 原本在 `then` 和 `else` 块里的每条指令前面，都加上了一个谓词前缀（Guard）：
        * `P1 inst 3`, `P1 inst 4`
        * `P2 inst 5`, `P2 inst 6`
    - **执行机制**：CPU **同时把 `inst 3` 到 `inst 7` 全部取指并送进流水线执行**。直到指令**快要修改寄存器或写入内存时，硬件才去检查它绑定的谓词寄存器**：如果为 `1`，正常写回结果；如果为 `0`，就把这条指令的写使能关掉，不产生任何副作用。

##### 优点

1. **Control flow $\rightarrow$ data flow**：消除了跳转带来的控制冒险（Control Hazard），把“要不要执行 `inst 3`”的控制问题，变成了“`inst 3` 依赖谓词寄存器 `P1` 的值”的普通数据依赖。
2. **Exposes parallelism (inst3-7 can be fetched in parallel)**：原本被两个跳转拆得支离破碎的短 Basic Block，现在合并成了一个很长的直行代码块。这非常**有利于超标量或 VLIW 处理器在同一个周期内同时取指**、同时发射并执行原本处于不同分支里的指令。
3. **No branch, no misprediction**：彻底免除了 BTB 查表、预测器预测以及最痛的流水线 Flush。**对于那些极难预测的随机条件分支，可以大幅提升性能**。

##### 缺点与局限

1. **仅适用于短分支体**：这种做法的代价是**无论条件成不成立，两条分支的指令都要消耗硬件执行单元和动态功耗去跑一遍**，最后扔掉一半的结果。如果 `then` 或 `else` 里只有 1~3 条指令，赚回来的分支预测失败惩罚很值；但**如果里面有几十条指令甚至有循环，强行两条路都跑会导致严重的资源浪费和性能下降**。
2. **Complicates hw by adding logic to critical path, clock speed**：
    * **ISA 与编码开销**：每条指令都需要额外的比特位来指定谓词寄存器。
    * **微架构灾难（尤其是对乱序执行 OoO 处理器）**：这是最致命的一点。在基于 RISC-V/x86 的现代乱序执行流水线中，**寄存器重命名（Register Renaming）** 阶段默认“只要一条指令有目的寄存器 `rd`，它就会产生一个新值写入物理寄存器”。但引入全谓词执行后，指令执行前**并不知道它的谓词是 1 还是 0**（也就是说它可能写、也可能不写 `rd`）。如果最后谓词是 0 不写，那依赖它的后续指令该读取旧的物理寄存器还是新的？为了处理这个问题，硬件必须把旧的目的寄存器值也作为隐式源操作数读进流水线，最后在写回前加一个 Mux 二选一。这不仅平白增加了寄存器堆的读端口和物理寄存器寿命，还会直接压长关键路径、限制时钟频率。
3. **Nest branches**：如果代码是 `if (a) { if (b) { ... } else { ... } }` 这种多层嵌套分支，谓词之间就需要做**复杂的布尔逻辑运算**，不仅谓词寄存器不够用，控制流合并后无效指令的比例也会指数级升高，编译器处理起来非常头疼。

### 3.9 Summary

![alt text](assets/image-18.webp)

## IV. Software Scheduling

### 4.1 Introduction


Software Scheduling 的目标：**寻找互不依赖的指令，减少流水线空闲周期（Stalls）**。

- 调度必须考虑两个方面：
    - 程序**本身可利用的 ILP**（Software 视角）
    - 以及目标微架构中**各功能单元的 Latency**（Hardware 视角）

核心处理策略就是：**Pipeline Scheduling + Loop Unrolling**：

- Pipeline Scheduling：在编译器里重新排列指令顺序，在不改变指令数量的前提下，通过**合法的指令重排填充流水线的 Stall**。
    - 核心方法：将 **dependent 指令**与 **source 指令**隔开，间隔长度应等于**source 指令的流水线延迟**。 
- Loop Unrolling：复制循环体，减少循环控制开销，同时暴露更多跨迭代的 ILP。
- 联合优化：Combined = Pipeline Scheduling + Loop Unrolling。**先通过展开暴露独立指令，再通过调度将它们安排到合适的执行周期**。

本节中，我们将对如下案例进行分析，探讨 Pipeline Scheduling 和 Loop Unrolling 两种（及其联合）策略在其上的优化效果。

**C code**:

```c
for (i = 999; i >= 0; i = i-1)
    x[i] = x[i] + s;
```

Assembly (MIPS):

```assembly
Loop: L.D F0, 0(R1)      ; F0=x[]
      ADD.D F4, F0, F2   ; F2=s
      S.D F4, 0(R1)
      DADDUI R1, R1, #-8 ; 8B DW
      BNE R1, R2, Loop   ; low addr
```

我们**考虑如下“数据产生-使用”延迟**：

| Instruction producing result | Instruction using result | Latency in clock cycles |
| :--- | :--- | :---: |
| FP ALU op | Another FP ALU op | 3 |
| FP ALU op | Store double | 2 |
| Load double | FP ALU op | 1 |
| Load double | Store double | 0 |

根据以上指令间隔表，我们可以推导出未经优化的指令执行序列：

```assembly {.code-red hl_lines="2 4 5"}
Loop: L.D F0, 0(R1)
      stall                ; Load -> FP ALU
      ADD.D F4, F0, F2
      stall                ; FP ALU -> Store
      stall                ; FP ALU -> Store
      S.D F4, 0(R1)
      DADDUI R1, R1, #-8
      stall 
      BNE R1, R2, Loop
```

> 这里 `DADDUI` 指令和 `BNE` 指令之间的那个 Stall 出现的原因是：**整数指令的 source-use 延迟**。具体来说：
>
> - `DADDUI R1, R1, #-8`: 在 **EX 阶段（第 3 级）** 才通过 ALU 计算出新的 `R1` 值，并在该周期结束时把结果锁存到 EX/MEM 流水线寄存器中。
> - `BNE R1, R2, Loop`: 在 **ID 阶段（第 2 级）** 就需要读取 `R1` 的值作为 source operand。由于 `DADDUI` 此时正位于 EX 阶段进行计算，因此只能等到下一个周期通过旁路转发得到 `R1` 的新值。
> 
> 因此在 `DADDUI` 和 `BNE` 之间产生了一个 Stall。

在未进行任何优化的情况下，**一次循环迭代需要消耗 9 个 Cycles，其中有 4 个都是 Stall Cycles**。

### 4.2 Pipeline Scheduling

我们对上述指令流序列施以指令重排，尝试把 Stall Cycles 填满。

```assembly {.code-red hl_lines="4 5"}
Loop: L.D F0,0(R1)
      DADDUI R1,R1,#-8
      ADD.D F4,F0,F2
      stall
      stall
      S.D F4,8(R1)
      BNE R1,R2,Loop
```

我们将与 `L.D F0, 0(R1)` 不存在 RAW 依赖的指令 `DADDUI R1, R1, #-8` 提前到 `L.D` 之后执行，这样就可以在 `L.D` 的 **Load 延迟期间计算出新的 `R1` 值**，从而减少了 Stall。对于后续的结果写回 `S.D`，我们只需要修改一下立即数即可。

这样就能省掉 2 个 Stall Cycles，**每次循环迭代只需要 7 个 Cycles**。但是目前这 7 个 Cycles 里:

- 仍然有 2 个 Stall Cycles
- 还有两条循环控制指令：`DADDUI` 和 `BNE`

也就是说真正用于执行任务计算逻辑的只有 3 个 Cycles。

但是目前已经没有更多指令可以用于填充剩下的 2 个 Stall 了。如果我们还想塞入更多有效指令填充 Stall，可以采用下面介绍的 **Loop Unrolling** 方法。

### 4.3 Loop Unrolling

Loop Unrolling 的核心思想是：**把循环体展开多次，减少循环控制开销，同时暴露更多的独立指令**。

#### Step 1. Loop Unrolling

我们**将原始循环展开四次**：

```assembly {.code-red hl_lines="2 4 5 8 10 11 14 16 17 20 22 23 26"}
Loop: L.D F0,0(R1)
      stall
      ADD.D F4,F0,F2
      stall
      stall
      S.D F4,0(R1)       ; drop DADDUI & BNE
      L.D F6,-8(R1)
      stall
      ADD.D F8,F6,F2
      stall
      stall
      S.D F8,-8(R1)      ; drop DADDUI & BNE
      L.D F10,-16(R1)
      stall
      ADD.D F12,F10,F2
      stall
      stall
      S.D F12,-16(R1)    ; drop DADDUI & BNE
      L.D F14,-24(R1)
      stall
      ADD.D F16,F14,F2
      stall
      stall
      S.D F16,-24(R1)
      DADDUI R1,R1,#-32
      stall
      BNE R1,R2,Loop
```

此时需要消耗 27 个 Cycles 来完成 4 次循环迭代，平均**每个元素计算需要消耗 6.75 个 Cycles**。相比于原始的 9 个 Cycles，有一定提升（**主要是循环控制指令的合并**），不过提升不算太大。但是 Loop Unrolling 的真正价值在于**暴露了更多的 ILP 空间**，从而**为后续进一步施加 Pipeline Scheduling 提供了更多的优化空间**。

#### Step 2. Pipeline Scheduling

我们对循环展开后的指令流序列进行合适的重排调度，得到了如下优化后的指令流：

```assembly {data-green-lines="2 6 10" data-sky-lines="3 7 12" data-purple-lines="4 8 13" data-red-lines="11 14"}
Loop: L.D F0,0(R1)
      L.D F6,-8(R1)
      L.D F10,-16(R1)
      L.D F14,-24(R1)
      ADD.D F4,F0,F2
      ADD.D F8,F6,F2
      ADD.D F12,F10,F2
      ADD.D F16,F14,F2
      S.D F4,0(R1)
      S.D F8,-8(R1)
      DADDUI R1,R1,#-32
      S.D F12,16(R1)
      S.D F16,8(R1)
      BNE R1,R2,Loop
```

可以发现，我们通过适当的指令重排，**完美消除了原来所有的 Stall Cycles，填满了有效指令！**。

现在，**每次循环迭代只需要 13 个 Cycles**，平均**每个元素计算只需要消耗 3.25 个 Cycles**。相比于原始的 9 个 Cycles，**有了显著提升**。

但是循环展开也不是没有代价的，它的问题在于**大幅增加了寄存器的使用开销**：原循环同时活跃的浮点寄存器只有 3 个（F0, F4, F2），**展开 4 倍后暴涨到 9 个**（F0, F4, F6, F8, F10, F12, F14, F16, F2）。这也是为什么展开因子不能无限增大的原因——一旦超出 ISA 提供的架构寄存器上限，就会**触发寄存器溢出**，被迫把**临时变量存回内存**，性能反而会雪崩。

### 4.4 Strip Mining

前面的例子写死了 `for (i = 999; i >= 0; i--)`，循环次数恰好是 $n = 1000$，能被展开因子 $k = 4$ 整除。
但在实际工程中，**循环次数 $n$ 往往在编译期是未知的**（比如传进函数的一个变量 `n`），或者 $n$ 不能被 $k$ 整除（比如 $n = 1003$）。如果直接用展开 4 倍的循环，就会多算或少算几个元素，导致程序出错或内存越界。

核心解法就是 **Strip Mining**。它的思想非常简单实用，就是把原来的一个循环拆成前后两个串行循环：

1. **第一个循环（余数循环 / 预处理循环）**：以**未展开**的原始形态运行 **$n \bmod k$** 次，先把“零头”处理掉（例如 $1003 \bmod 4 = 3$ 次）。
2. **第二个循环（主循环）**：运行**展开 $k$ 倍并深度调度优化后**的高效代码，执行 **$\lfloor n / k \rfloor$** 次（例如 $\lfloor 1003 / 4 \rfloor = 250$ 次，每次处理 4 个元素，共 1000 个元素）。

> *注：在工程中，有时也会把余数循环放在主循环后面作为收尾 Epilogue loop，效果一样。此外，在向量处理器 Vector / SIMD 指令集时，当数组长度不是向量寄存器宽度的整数倍时，用的也是完全相同的 Strip Mining 思想。*


### 4.5 Summary

关于 Loop Unrolling + Pipeline Scheduling，**Compiler 需要做的决策和变换**需要包括：

1. **Independent loop**：编译器必须先做依赖分析，确认不同迭代之间**没有循环携带依赖**。如果代码是 `x[i] = x[i+1] + s`，第 $i$ 次迭代依赖第 $i+1$ 次的结果，就不能随意并行重排。
2. **Use different registers**：通过**静态寄存器重命名**（`F0/F4` $\rightarrow$ `F6/F8`...），消除因复用寄存器导致的假依赖（WAR / WAW 名相关）。
3. **Eliminate extra test and branch instructions（消除多余的测试和跳转）**：合并指针步进（`#-32`），删掉中间冗余的 `DADDUI` 和 `BNE`，直接压低控制开销。
4. **通过内存地址分析重排 Load 和 Store**：这是静态调度里技术难度极高的一步！上述案例中，第 2 次迭代的 `L.D F6, -8(R1)` 被提前到了第 1 次迭代的 `S.D F4, 0(R1)` **之前**。编译器必须通过**符号地址分析**，百分之百证明 `0(R1)` 和 `-8(R1)` 绝不可能指向同一块内存地址，否则就会发生**内存 RAW 错误**！
5. **Schedule the code**：根据目标微架构的流水线延迟表，调整指令发射顺序以填满所有 Stall。

#### 静态调度的三大局限性

1. **代码膨胀与 I-Cache Miss**：展开 $k$ 倍意味着循环体指令数量近似膨胀 $k$ 倍。如果展开后的代码体积超出了 L1 I-Cache的容量或导致冲突缺失，**频繁的 I-Cache Miss 惩罚（几十上百个周期）会瞬间把静态调度省下的几个周期吞噬殆尽**。
2. **寄存器短缺**：循环展开需要大量的物理/架构寄存器来做静态重命名。在 RISC-V 或 MIPS 中只有 32 个浮点寄存器，对于复杂循环体（比如矩阵乘法内层循环），**展开几倍就会把寄存器耗光**。一旦寄存器不够用，编译器**被迫插入栈存取指令（Register Spilling，寄存器溢出）**，性能会不升反降。
3. **Compiler complexity**：
    * 在 C/C++ 等带有指针的语言里，很多时候编译期根本无法判断两个指针 `p[i]` 和 `q[j]` 是否指向同一块内存，编译器为了保命只能放弃重排。
    * 静态调度**高度绑定特定处理器**的流水线延迟（比如绑定了 `ADD.D -> S.D` 延迟为 2）。如果代码拿到下一代微架构上运行，**延迟变了或者发射宽度变了，编译好的静态序列就不再最优**。
    * 静态调度还无法应对运行时的动态突发事件（例如某次 `L.D` 发生了 **D-Cache Miss**，需要等上百个周期，**静态排好的序列照样死锁**）。

## V. Dynamic Scheduling

### 5.1 Introduction

#### 5.1.1 Motivation

观察如下 Simple Pipeline 中的指令流序列：

```assembly
DIV.D F0, F2, F4       ; 浮点除法极慢（比如要 20~40 个周期）
ADD.D F10, F0, F8      ; 依赖 F0（RAW 真依赖），必须等 DIV.D 算完
SUB.D F12, F8, F14     ; 和前面两条完全无关！← 却被迫一起堵死
```

在例如 RISC-V 经典五级流水线等简单流水线中，ID 阶段集成了“译码 + 冒险检测 + 读操作数 + 发射到执行单元”所有功能。
如果不考虑额外旁路转发，当 `ADD.D` 因为缺少 `F0` 停在 ID 阶段时，它就只能被迫 Stall，**把后面完全独立的 `SUB.D` 也死死堵在了 IF/ID 阶段**，导致**浮点减法器明明闲着却拿不到指令去干活**。

又如，**Compiler 在编译时，不知道运行时的突发状况**：

- 比如某条 `load` 指令突然遇到了 Cache Miss
- 在执行时遇到了中断
- `ld x5 0(x7)` -> `sd x6 0(x8)` 编译器无法确定是否指向同一块内存，因此无法执行重排调度。

这时候，**因为代码顺序早就定死了**，Pipeline 只能 Stall——**这种问题是 Software Scheduling 无法解决的**。

**Dynamic Scheduling（动态调度）被引入以解决这一问题**。核心思想：**打通超车通道——In-order issue, OOO execution & completion**

动态调度的本质就是**硬件在运行时重新安排指令的执行顺序**，例如，对于上述代码，如果我们将 `ID` 阶段拆成两步：

1. **Issue（顺序发射）**：按程序顺序译码，只检查**结构冒险**（比如对应的功能部件缓冲区还有没有空位）。只要有空位，哪怕操作数还没准备好，也先让指令进场到缓冲区里“坐着等”，**不要占着车道堵住后面的指令**。
2. **Execute（乱序执行）**：缓冲区里的指令各自盯着自己需要的操作数。一旦某条指令的操作数齐了，它就立刻发射到功能单元开始算。

于是流水线变成了：**顺序发射（In-order issue）$\rightarrow$ 乱序执行（OOO execution）$\rightarrow$ 乱序完成（OOO completion）**。

在上面的例子里，`DIV.D` 正在计算，`ADD.D` 进缓冲区里等着 `F0`，而 `SUB.D` 紧跟着进来发现 `F8, F14` 都是现成的，**立刻超车算完并写回结果**！

> **提前埋个伏笔**：
> 注意这里写的是 `OOO Completion`。如果允许指令“乱序完成并直接修改寄存器”，万一中间某条指令发生异常（比如缺页、除零）或者前面的分支预测错了，后面的指令已经把寄存器改掉了，现场就彻底乱了（即**非精确异常 Imprecise Exception**）。这正是后面引入 **ROB（Reorder Buffer，重排序缓冲区）** 把“完成”改成**顺序提交（In-order Commit）**的原因。

#### 5.1.2 Data Hazards

在简单顺序流水线里，我们主要只用防备 **RAW（真相关）**，**WAR 和 WAW 几乎不会发生**，因为指令流队列按照规矩排队读、排队写。

但一旦允许“超车乱序”，**WAR (Anti-dependence)** 和 **WAW (Anti-dependence)** 就会瞬间变成致命的 Bug。

观察如下指令流队列：

![alt text](assets/image-19.webp)

除了三处 True Dependence：

* `F0`: `1. DIV.D` $\rightarrow$ `2. ADD.D`
* `F6`: `2. ADD.D` $\rightarrow$ `3. S.D`
* `F8`: `4. SUB.D` $\rightarrow$ `5. MUL.D`

还隐藏着 **3 个由“寄存器名字不够用/重复使用”导致的假依赖（Name Dependences）**：

1. **Anti-dependence (`F8`)（WAR）**：`2. ADD.D` 要读旧 `F8`，`4. SUB.D` 要写新 `F8`。如果 `4. SUB.D` 趁着 `2. ADD.D` 还在等 `F0` 时超车算完并覆盖了 `F8`，那 `2. ADD.D` 之后读到的 `F8` 就错了！
2. **Anti-dependence (`F6`)（WAR）**：`3. S.D` 要读 `2. ADD.D` 算出的 `F6`，`5. MUL.D` 要写新 `F6`。如果 `5. MUL.D` 跑在 `3. S.D` 前面覆盖了 `F6`，存入内存的数据就错了！
3. **Name dependence (`F6`)（WAW）**：`2. ADD.D` 和 `5. MUL.D` 都要写 `F6`。按程序顺序，最终 `F6` 里应该留的是 `5. MUL.D` 的结果。但如果 `5. MUL.D` 比 `2. ADD.D` 先算完先写，`2. ADD.D` 后来再写一次，就会把正确结果覆盖掉！

但是事实上，它们之间并没有存在真正的数据依赖关系，只是**因为它们读/写的寄存器刚好是同一个名字**——只要我们换成其他寄存器名字分隔开就好了。

这就是**寄存器重命名（Register Renaming）**的核心思想：**把 WAR 和 WAW 的假依赖消灭掉，让指令流里只剩下真正的 RAW 真依赖**。

上图下半部分就是施加了寄存器重命名之后的指令流队列，结果便是：

* 所有的 WAR 和 WAW **全部灰飞烟灭**！
* 整个代码块分裂成了两条互不干扰的纯数据流：`DIV.D -> ADD.D -> S.D` 和 `SUB.D -> MUL.D`，后者 `SUB.D -> MUL.D` 可以完全不管前面慢吞吞的 `DIV.D` 直接发射执行！

> 在之前的 Software Scheduling 里，重命名是由 Compiler 在展开循环时**手动改名字**（`F0/F4 -> F6/F8`）实现的。而在 Dynamic Scheduling 里，这由**硬件在运行时自动完成**，哪怕遇到静态编译解决不了的分支、无需重新编译旧二进制程序也能生效！

### 5.2 Tomasulo Algorithm Microarchitecture

#### 5.2.1 Hardware Microarchitecture

观察如下硬件架构图：

![alt text](assets/image-20.webp)

各硬件单元的定位与互连关系如下：

##### ① Instruction Queue & Buses

* **Instruction Queue（指令队列，FIFO）**：接收来自取指单元（Instruction Unit）已取指/初步译码的指令，严格保持 **程序顺序（In-order）** 先进先出。它取代了简单流水线中单一的 `IF/ID` 流水线寄存器，将前端取指与后端发射解耦。
* **分流路径**：
    * **Load/Store 操作** $\rightarrow$ 送往 **Address Unit（地址计算单元）**，随后进入 **Load Buffers** 或 **Store Buffers**。
    * **Floating-point 操作** $\rightarrow$ 通过 **Operation Bus（操作总线）** 送往对应功能单元前端的 **Reservation Stations（保留站）**。

##### ② FP Registers & Operand Buses

* **FP Registers**：即体系结构浮点寄存器堆，其内部/旁侧附带了 **Register Status 表（`Qi` 字段）**。
* **Operand Buses（操作数总线）**：将 FP Registers 中当前有效的数据读出，送往：
    1. 各个 **Reservation Stations**（作为算术指令的**源操作数**）；
    2. **Store Buffers**（作为 `S.D` 指令待写入内存的**源数据**）。

##### ③ Reservation Stations & Load/Store Buffers

* **Reservation Stations**：
    * 分别挂载在 **FP Adders**（图中 3 个槽位：`Add1, Add2, Add3`）和 **FP Multipliers**（图中 2 个槽位：`Mult1, Mult2`，同时处理乘除法）之前。
    * **核心作用**：作为指令等待操作数就绪的“暂存与**监听缓冲区**”，同时其自身编号（Tag）在硬件上充当了**隐式重命名寄存器**。
* **Address Unit、Load Buffers 与 Store Buffers**：
    * **Address Unit**：负责计算访存指令的有效地址（`Base Reg + Immediate Offset`）。
    * **Load Buffers / Store Buffers**：本质上是 **Memory Unit 专用的保留站**。
        * **Load Buffers**：保存待执行读内存操作的有效地址，从 Memory Unit 读出数据后直接**输出到 CDB**。
        * **Store Buffers**：需要保存两项信息——**有效地址**（来自 Address Unit）和**待写入的数据**（若发射时已就绪，来自 Operand Buses；若未就绪，则监听 CDB 捕获）。就绪后直接向 Memory Unit 的 `Address` 和 `Data` 端口发起写请求。

##### ④ Functional Units & Common Data Bus (CDB)

* **Functional Units（功能单元）**：包括 `Memory unit`、`FP adders`、`FP multipliers`。它们在内部可以是**多周期流水化**的，也可以是**非流水化**的，彼此**独立并行**工作。
* **Common Data Bus（公共数据总线，图中下红框）**：
    * **信号源（驱动端）**：连接 `Memory unit`（仅 **Load** 结果）、`FP adders`、`FP multipliers` 的输出端口。
        
        > **Store 操作不产生寄存器结果，因此 Store Buffers 不连接至 CDB 输出端**。

    * **信号宿（接收端，三大去向）**：CDB 采用单周期广播机制，同时连回三个位置：
        1. **FP Registers**：更新对应的**体系结构寄存器**；
        2. **Reservation Stations**：唤醒正在等待该结果的**后续算术指令**；
        3. **Store Buffers**：唤醒正在等待该数据写入内存的 **Store** 指令。

> *(注：传统基础模型假设只有一条 CDB，若同一周期有多个功能单元同时计算完成，必须通过总线仲裁机制决定谁先占用 CDB，其余单元延迟一周期写回。)*

---

#### 5.2.2 Symbol "Protocol"

Tomasulo 算法的所有控制逻辑完全依赖以下两张硬件表的字段维护：

##### ① Reservation Station 字段

* **`Busy`**：1-bit 状态位，表示该保留站槽位当前是否被一条**尚未完成**（Write Result 未完成）的指令占用。
* **`Op`**：该保留站内指令需要执行的操作码（如 `ADD`, `SUB`, `MULT`, `DIV`, `Load`, `Store`）。
* **`Vj, Vk`**：两个源操作数的**实际数值（Value）**。
* **`Qj, Qk`**：两个源操作数的**来源标签（Tag）**，即将会产生该操作数的保留站或 Load Buffer 的编号（如 `Mult1`, `Load2`）。
    * **互斥不变量**：对于任意一个源操作数（$j$ 或 $k$），**`V` 字段和 `Q` 字段有且仅有一个有效**。也就是说：
        * 当操作数**已就绪**（或该指令不需要第二个操作数）时，`Q = 0` 无效，有效值存放在 `V` 中；
        * 当操作数尚**未产生**时，`V` 无效，`Q` 存放生产者**保留站的 Tag**。
* **`A`**：专门用于 Load / Store 缓冲器的地址字段。指令发射时暂存指令中的立即数偏移量；经过 Address Unit 计算后，更新为**有效地址**。

##### ② Register File Status（寄存器状态表）

* **`Qi`**：每个体系结构浮点寄存器（`F0, F2, ..., F30`）均对应一个 `Qi` 字段。
    * 若 `Qi[Fx] != 0`：表示当前流水线中有一条尚未写回结果的指令将会修改 `Fx`，且产生最新结果的保留站编号为 `Qi[Fx]`；此时寄存器堆中 `Fx` 存放的是**过期旧值**，后续指令不可直接读取。
    * 若 `Qi[Fx] == 0`（表中留空）：表示当前**没有 in-flight 的指令**会写 `Fx`，寄存器堆中的数值即是**最新有效值**。

---

#### 5.2.3 "Issue" → "Execute" → "Write Result" Control Flow

Tomasulo 将指令生命周期严格划分为 **Issue $\rightarrow$ Execute $\rightarrow$ Write Result** 三个阶段：

##### ① Issue（发射阶段：严格按程序顺序）

从 **Instruction Queue 队头取出下一条指令**。进行如下操作：

* **结构冒险检测**：检查对应类型功能单元的 Reserve Station**s** (or Load/Store Buffer) 是否存在 `Busy == No` 的 **Reserve Station (RS)**。
    * 若已满，发生**结构冒险**，暂停发射，**阻塞**队列后续指令。
    * 若有空闲槽位，见下：
* **分配保留站与硬件重命名**（设分配到的 **RS 编号为 $r$**，$r$ 是一个**单独 RS 的编号**，并非 Reserve Stations 整体编号）：
    1. 置 `Busy[r] = Yes`，写入 `Op[r]`。
    2. **读取源操作数或依赖标签**：对源寄存器 $S_1, S_2$ 查询 `Qi` 表：
        * 若 `Qi[S_1/2] == 0`：说明 RF 中数据**已是最新**，直接从 FP Registers 读取实际数值写入 `Vj[r]`，置 `Qj[r] = 0`。
        * 若 `Qi[S_1/2] != 0`：说明 RF 中数据**不是最新**，直接**将标签复制给保留站**，即 `Qj[r] = Qi[S_1/2]`（**动态重命名建立联系**）。
    3. **更新目的寄存器状态（WAW 消除的关键）**：对目的寄存器 $D$，令 `Qi[D] = r`。
        * 硬件电路上必须先完成步骤 2 读取源操作数的 `Qi`，再执行步骤 3 覆盖目的寄存器的 `Qi`，以正确处理如 `ADD.D F0, F0, F2` 这类源与目的寄存器相同的指令。
        * 如果写 `Qi[D]` 时发现 `Qi[D] != 0`，**直接覆盖**——这里是**无条件写，避免出现 `WAW` 假依赖**。
    4. **Load/Store 特殊处理**：将偏移量存入 `A[r]`。对于 Store 指令，同时按上述规则检查待存储数据寄存器的 `Qi` 并写入其值或标签。

##### ② Execute（执行阶段—乱序数据流驱动）

* **操作数监听与就绪**：所有仍在等待操作数的保留站（`Qj != 0` 或 `Qk != 0`）**持续监听 CDB**。一旦**检测到** CDB 广播的 Tag 与自身的 `Qj` 或 `Qk` 匹配，立即将 CDB 上的数据锁存进 `Vj` 或 `Vk`，并将对应的 `Qj` 或 `Qk` 清零。
* **发起执行**：当**检测到**某个保留站满足 `Qj == 0` 且 `Qk == 0`（且对应的功能单元空闲）时，向功能单元发起执行。

**基础 Tomasulo 的两项严格执行约束**：

1. **访存保序约束**：与寄存器不同，内存地址在 Issue 阶段尚未知晓，因此不能仅靠保留站标签解决内存数据冒险。
    * Load/Store 第一步先通过 Address Unit 计算出有效地址并存入 `A`。
    * **内存消歧规则**：一条 Load 在进入 Memory Unit 读数据前，必须确保所有**在程序顺序上早于它**且仍处于活跃状态的 Store 已经算完有效地址，且**没有地址冲突**（否则需等待该 Store 完成后才能读，防止内存 RAW 冒险）。同理，一条 Store 必须等早于它的同地址 Load/Store 全部完成后才能写内存（防止内存 WAR/WAW 冒险）。
2. **分支控制边界约束**：
    * **原因**：在**无 ROB** 的基础 Tomasulo 架构中，指令执行完毕后直接修改体系结构寄存器和内存，**没有任何回滚撤销机制**。因此，基础 Tomasulo 允许分支之后的指令提前 **Issue** 进保留站等待，但**严禁它们在先前的分支指令彻底解析完成前启动执行（Initiate Execution）**。否则一旦执行了错误指令，无法回滚将导致错误。后续引入 ROB 后，这一性能瓶颈将被打破。

##### 3. Write Result（写回阶段—广播唤醒与状态清理）

当功能单元（或 Load Buffer）计算完成并仲裁获得 **CDB** 使用权后，立即将二元组 `(Tag = r, Value = Result)` 广播到 CDB 上：

1. **更新等待中的保留站与 Store Buffer**：所有 `Qj == r`、`Qk == r` 的保留站及等待 `r` 的 Store Buffer 同步捕获 `Result` 并清除对应 `Q` 标签。
2. **条件性更新寄存器堆（彻底解决 WAW）**：FP Registers 检查所有寄存器的 `Qi` 字段。**仅当 `Qi[Fx] == r` 时**，才将 `Result` 写入 `Fx` 并将 `Qi[Fx]` 清零。
    * *为什么这能安全解决 WAW？* 假设指令 A（位于 `r1`）和更晚的指令 B（位于 `r2`）都要写 `F6`，此时 `Qi[F6]` 早已被指令 B 覆盖成了 `r2`。如果指令 A 比指令 B 晚完成并广播 `(r1, Result_A)`，寄存器堆发现 `Qi[F6] == r2 != r1`，会**直接忽略指令 A 对 `F6` 的写操作**，从而保证 `F6` 不会被老指令的迟到写回覆盖！同时，真正依赖指令 A 结果的中间指令早就在 Issue 时复制了 `r1` 标签，依然能正常**从 CDB 拿到 `Result_A`**。
3. **释放保留站 / Store Buffer**：置 `Busy[r] = No`。


---

#### 5.2.4 状态快照实例验证

我们可以直接用上面梳理的规则，检验下图给出的的运行瞬间快照表：

![alt text](assets/image-21.webp)

* `L.D F6, 32(R2)`：已完成 `Write Result`，因此其占用的 `Load1` 已被释放（`Busy = No`）。它的数据 `Mem[32 + Regs[R2]]` 已经通过 CDB 广播送入了 `Add1` 的 `Vk` 和 `Mult2` 的 `Vk`。
* `L.D F2, 44(R3)`：已算出有效地址 `A = 44 + Regs[R3]`，正在 Memory Unit 中执行读取（`Load2: Busy = Yes`）。
* `MUL.D F0, F2, F4`：占据 `Mult1`，已读取寄存器 `F4` 放入 `Vk`，因 `F2` 尚未就绪（`Qi[F2] = Load2`），故 `Qj = Load2`；同时将寄存器状态 `Qi[F0]` 更新为 `Mult1`。
* `SUB.D F8, F2, F6`：占据 `Add1`，在 `F6` **被后续指令改写前已提前拿到** `L.D F6` 广播的值放入 `Vk`，`Qj = Load2`；更新 `Qi[F8] = Add1`。
* `DIV.D F10, F0, F6`：占据 `Mult2`，等待 `MUL.D` 产生 `F0`（`Qj = Mult1`），同时已拿到 `F6` 放入 `Vk`；更新 `Qi[F10] = Mult2`。
* `ADD.D F6, F8, F2`：占据 `Add2`，两个操作数均未就绪（`Qj = Add1`, `Qk = Load2`）；更新 `Qi[F6] = Add2`。

**WAR/WAW 消除验证**：注意此时 `Qi[F6]` 已经指向 `Add2`，但 `SUB.D` 和 `DIV.D` 在 `Add1`/`Mult2` 中**早已安全持有旧 `F6` 的真实数据**，后续 `ADD.D` 无论何时完成写回 `F6`，都**绝不会破坏前面指令的读取结果**。为什么能够做到这种消除而不像简单流水线那样存在**千丝万缕的耦合**？本质就是这里多了 Reserve Station 中实打实的寄存器资源用来存旧数据，起到一个缓冲和“**隐式寄存器重命名**”的作用。

我们再来看个例子，分析一下 WAW 是怎么在不知者不觉间就没了的：

考虑如下指令流：

```assembly
I0: MUL.D F5, F4, F3
I1: MUL.D F5, F3, F2
I2: ADD.D F8, F5, F9
```

- **Q1**: `I0` 的 Issue 阶段往 `Qi[F5]` 写什么？
    - `I0` 往 `Qi[F5]` 中写入的是它所分配到的**全局唯一保留站槽位编号**，例如 **`Mult1`**。
- **Q2**: `I1` 的 Issue 阶段发现 `Qi[F5]` 不为 0，已经是 `Mult1`，还会继续往里写吗？
    - **答案是：不仅要继续写，而且是“无条件直接覆盖写入 `Mult2`”，绝不因为 WAW 而停顿！**

让我们严谨验证为什么“直接覆盖”在**任何乱序完成顺序**下都是 100% 正确的：

1. **首先，为什么必须覆盖？**
    - `Qi[F5]` 的物理语义是：**“按当前已发射的程序顺序，最后一条将会写 `F5` 的 in-flight 指令是谁”**。从 `I1` 发射这一刻起，后面紧接着发射的 `I2`（需要读 `F5`）必须拿到 `I1` 的结果，而不是 `I0` 的结果。所以 `Qi[F5]` 必须更新为 **`Mult2`**。
2. **其次，覆盖会不会破坏夹在 `I0` 和 `I1` 之间的指令？**
    - 假设在 `I0` 和 `I1` 之间其实还有一条读 `F5` 的指令 `I0.5`：由于 **Issue 阶段是严格按程序顺序进行的**，`I0.5` 一定早在 `I1` 之前就完成了 Issue，它早已经把 **CDB 上的 `Mult2`** 复制进了自己的 `Qj/Qk` 里。因此 `I1` 后来覆盖 `Qi[F5]`，根本不会影响 `I0.5` 的数据依赖！
3. **最后，当 `I0` 和 `I1` 乱序完成时，`F5` 寄存器里的值会不会乱？**
    - 我们来验证两种写回顺序：
    * **情况 A：`I1` 比 `I0` 先算完（乱序完成，发生了 WAW 潜在威胁）**
        1. `I1` 先广播 `(Mult2, Val_1)`：寄存器堆检查 `Qi[F5] == Mult2`（匹配！），将 `Val_1` 写入 `F5`，并将 `Qi[F5]` 清零（`0`）。
        2. `I0` 后广播 `(Mult1, Val_0)`：寄存器堆检查 `Qi[F5]`，发现当前是 `0`（不等于 `Mult1`！），**直接丢弃/禁止对 `F5` 的写使能**！最终 `F5` 保留了正确的 `Val_1`。
    * **情况 B：`I0` 比 `I1` 先算完（正常顺序完成）**
        1. `I0` 先广播 `(Mult1, Val_0)`：寄存器堆检查 `Qi[F5]`，发现当前是 `Mult2`（不等于 `Mult1`！），**同样禁止写入 `F5`**，`Qi[F5]` 保持 `Mult2` 不变。若中间有 `I0.5` 在等 `Mult1`，它会直接**从 CDB 拿走 `Val_0`**，根本无需经过寄存器堆！
        2. `I1` 后广播 `(Mult2, Val_1)`：寄存器堆检查 `Qi[F5] == Mult2`（匹配！），将 `Val_1` 写入 `F5`，并将 `Qi[F5]` 清零。

> **RTL 电路级补充细节**：如果 `I1` 的源操作数里自己也用到了 `F5`（例如 `MUL.D F5, F5, F2`）怎么办？
> 在同步数字电路中，`Qi[F5]` 是由时钟边沿触发的寄存器（Flip-Flop）。在 `I1` 的 Issue 周期内，读取 `Qi[F5]` 送往 `Mult2.Qj` 连的是寄存器**当前 Q 端输出**（即旧值 `Mult1`），而写入新值 `Mult2` 连的是寄存器 **D 端输入**，直到该周期结束的**下一个时钟上升沿才锁存生效**。因此在同一个周期内“先读后覆写”在硬件上天然无冲突。

### 5.3 Tomasulo Algorithm Example

假设不同指令的 EXE 执行周期数满足下表：

| 指令类型 | EXE 执行周期数 |
| --- | --- |
| Load | 2 |
| ADD | 2 |
| SUB | 2 |
| MUL | 10 |
| DIV | 40 |

<iframe src="./viewer/tomasulo-example/index.html" title="Tomasulo 算法逐 Cycle 示例" loading="lazy" style="display: block; width: 100%; aspect-ratio: 1288 / 1000; border: 0;"></iframe>

> [在独立页面查看](viewer/tomasulo-example/index.html){ target="_blank" rel="noopener" }

### 5.4 Hardware-Based Speculation and ROB

> 这一部分是现代超标量乱序处理器（Out-of-Order Superscalar）架构设计的核心转折点：它把的 Dynamic Branch Prediction 和 Tomasulo 融合在了一起，形成了现代 CPU 后端微架构的完全体——基于硬件投机的乱序执行、顺序提交微架构（OOO Execution, In-order Commit）。


#### 5.4.1 Shortcomings of Tomasulo without Speculation

在上一节我们介绍的**基础版 Tomasulo 算法**中，指令一旦在 `Write Result` 阶段广播到 CDB，就会**直接修改体系结构寄存器堆**，Store 指令也会直接写入 **Memory Unit**。

这种“乱序完成并直接修改体系结构状态”的机制，在微架构上存在两个无法回避的结构性缺陷：

1. **跨 Basic Block 的 ILP 被控制冒险死死锁住**
    由于没有状态回滚机制，基础 Tomasulo **不允许越过未解析的分支去执行指令**。也就是说一旦遇到分支指令，必须**等待分支指令解析完毕，确定出跳转地址后，才能继续执行后续指令**。然而在真实程序中，平均每 **4~7 条指令**就会遇到一个条件分支。如果每次遇到分支都要卡住后续所有指令的执行，直到分支计算完才能启动，那么再强大的 RS 和多发射功能单元也会长期处于空闲状态，挖掘出的 ILP 非常有限。
2. **乱序完成导致 Imprecise Exceptions**
    即使不考虑分支，假设第 1 条慢指令 `DIV.D` 在第 20 周期才触发“除零异常”或“缺页异常”，而排在它后面的第 2 条快指令 `ADD.D` 在第 5 周期就已经算完并把结果写进了 `F0`。当第 20 周期处理器停下来处理异常时，体系结构状态已经包含了“本不该被执行的第 2 条指令”的副作用，**操作系统无法恢复现场并重入执行**。

那么什么是 Hardware-Based Speculation？核心就是：

**Dynamic Branch Prediction** $+$ **Dynamic Scheduling** $->$ **Speculation**。

它的核心思想是：

1. 不仅**越过未解析**的分支去取指和 Issue，而且直接沿着预测路径投机地启动执行（Speculative Execution）甚至算出结果；
2. 但**严禁**在分支**被证实预测正确之前**，对体系结构状态做任何**不可撤销的修改**（Irrevocable actions，即写寄存器、写内存、触发异常）。

为此，必须在指令生命周期的最后强行拆出第 4 个阶段——**`Commit（提交）`**：

1. **执行可以乱序（OOO execution）**，算出结果后先存放在一个临时硬件缓冲中；
2. **提交必须严格按程序顺序（In-order commit）**：只有当指令排在程序最前端（所有**更早的分支均已解析且预测正确、更早的指令均无异常**）时，才允许它把结果正式提交到寄存器或内存。如果预测错了，只需**清空临时缓冲里这条分支之后的所有 Speculation 结果**并重启取指即可。


#### 5.4.2 Reorder Buffer (ROB)

**Reorder Buffer（ROB，重排缓冲）** 是实现上述 "OoO Execution, In-order Commit" 或者说 Speculation Execution 的核心硬件单元。

ROB 本质上是一个**按程序顺序（FIFO）分配与释放的硬件环形队列**：每条指令在 `Issue` 阶段按顺序进入 ROB 队尾，在 `Commit` 阶段从 ROB 队头按顺序退出。

在微架构中，ROB 同时承担两项核心职责：

1. **秩序维持与状态隔离缓冲**：隔离“执行完成（`Write Result`）”与“架构状态更新（`Commit`）”，支撑分支预测失败的**快速 Flush 回滚**，以及**精确异常的顺序触发**。
2. **临时寄存器重命名载体与操作数供应商**：
   * 在基础 Tomasulo 中，由保留站（RS）充当重命名载体，RS 必须一直占用到写回为止。
   * 引入 ROB 后，指令在 `Write Result` 阶段就把结果写进自己对应的 **ROB 表项**，**RS 在此时即可立即释放**供新指令复用！而在 "Write Result" → "Commit" 这段时间窗口内，该指令的结果尚未进入体系结构寄存器，因此 **ROB 必须取代 RS，充当这期间新发射指令的操作数供应商**。

**ROB Entry** 的四大核心字段如下：

1. **`Instruction type`**：标明该指令是 `Branch`、`Store`还是 `Register`（ALU 运算或 Load）。
2. **`Destination`**：
    * 对于 `Register` 类型：存放目的**体系结构寄存器编号**（如 `F0`, `F6`）；
    * 对于 `Store` 类型：存放计算出的**有效内存地址**；
    * 对于 `Branch` 类型：通常不用（或辅助记录跳转信息）。
3. **`Value`（结果值）**：存放指令执行完成后的输出结果，直到 Commit 阶段才从这里搬运到寄存器或内存：
    * 对于 `Register` 指令是计算/Load 值；
    * 对于 `Store` 指令是待写入内存的数据；
    * 对于 `Branch` 指令可用于记录分支判定结果
4. **`Ready`**：标识该指令是否已经完成执行且其 `Value` 已就绪。只有当 ROB 队头表项的 `Ready == Yes` 时，才允许进行 `Commit`。



#### 5.4.3 Tomasulo + ROB Microarchitecture

如下是增加了 ROB 后的 Tomasulo microarchitecture 示意图：

![alt text](assets/image-22.png)

##### ① `Reorder Buffer` 串联在 CDB 与 `FP Registers` 之间

* **基础 Tomasulo**：CDB 广播线直接连回 `FP Registers` 写入口。
* **Tomasulo + ROB**：CDB 广播线**不再直连 `FP Registers`**，而是改接到右上角的 **`Reorder Buffer`**。

**Commit 通路**：`Reorder Buffer` 下方引出 **`Reg #`（来自 `Destination` 字段）** 和 **`Data`（来自 `Value` 字段）** 两条总线，接入 `FP Registers`。只有当队头指令 Commit 时，ROB 才驱动这两条总线正式改写 `FP Registers`。

**Issue 分配通路**：`From instruction unit` 在将指令发往 RS / Address Unit 的同时，必须同步向 `Reorder Buffer` 队尾分配一个表项。

---

##### ② 重命名 Tag 体系切换 & 操作数双源读取

观察图中 `Operand buses` 的源头，以及 `Reorder Buffer` 向下延伸至保留站和 Load/Store 的红色指示通路：

* **Tag 体系切换**：现在寄存器状态表 `Qi[Fx]`、以及保留站里的 `Qj / Qk` 所存放的标签，**不再是保留站编号（如 `Mult1`），而是生产者指令对应的 `ROB 表项编号`（如 `#1, #2, ...`）**！每个保留站内部也增加了一个 `Dest` 字段，用来记住自己算完后要把结果广播给哪个 ROB 编号。
* **Issue 阶段操作数读取的三种情况**：当新指令在 Issue 阶段读取源操作数 `Fx` 时，先查询 `Qi[Fx]`（现指向 ROB 编号 `b`）：
    1. **情况 A（无 in-flight 写者，`Qi[Fx]` 为空）**：直接从 **`FP Registers`** 经 `Operand buses` 读取已提交的稳定值存入 `Vj/Vk`。
    2. **情况 B（in-flight 但已算完，`Qi[Fx] = b` 且 `ROB[b].Ready == Yes`）**：说明生产者已经完成了 `Write Result` 但还没到 `Commit`！此时直接由 **`Reorder Buffer`** 将 `ROB[b].Value` 送到 `Operand buses` 上（图中红色箭头所指通路），写入新指令的 `Vj/Vk`，并置 `Qj/Qk = 0`。
    3. **情况 C（仍在执行未算完，`Qi[Fx] = b` 且 `ROB[b].Ready == No`）**：将 ROB 标签 `b` 写入新指令保留站的 `Qj/Qk`，等待 CDB 广播 `(ROB_tag = b, Value)`。

Issue 阶段，指令随便读取操作数，即便它看到了：

- `Qi[Fx] =b`，`ROB[b].Ready = Yes`，即生产者已经算完了结果，但还没 Commit；
- 该指令属于的分支实际上是错的，但是结果已经出来了

也无妨，捅破了天也没关系，因为这些结果只是位于 ROB 中，还没有执行 Commit，到时候只要正确冲刷掉就行。

---

##### ③`Store Buffers` 被撤销并入 `ROB`

基本 Tomasulo 微架构中原本并排的 `Store buffers` 和 `Load buffers`，现在**只剩下了 `Load buffers`**，`Store buffers` 完全消失了。

**为什么要合并？** 因为ROB 表项天然拥有 `Destination` 和 `Value` 字段，功能上**完全覆盖了原 Store Buffer**，若再保留独立 Store Buffer 属于硬件冗余（且难以和 ROB 队头同步保序）。

这里我们不妨理一理 **Store 指令的数据通路**：

1. **地址流**：`Instruction queue` $\rightarrow$ `Address unit` 计算出有效地址 $\rightarrow$ ，并且写入 `Reorder buffer` 对应表项的 `Destination` 字段。
2. **数据流**：
    * 在 Issue 时，从 RF 或 ROB 进入 ROB Entry
    * 或在 EXE 期间，监听 **CDB** 直接写入 ROB Entry
3. **Commit 写内存流**：当该 Store 指令到达 ROB 队头且**地址与数据均就绪**时，ROB 将 `address` 与 `data` 直接送入 `Memory unit` 完成最终写内存操作。

---

> 注：
> 
> - *Load 指令依然保留在 `Load buffers` 中，地址由 `Address unit` 送入 `Load buffers`，从 `Memory unit` 读出 `Load data` 后送往 `CDB`，再写入 `ROB` 等待 Commit；*
> - *同时，为了防止内存 RAW 冒险，Load 在执行前仍需检查 ROB 中所有排在它之前的 Store 表项的 `Destination` 地址是否冲突。*

Tomasulo 集成 ROB 前后的微架构对比：

| 对比维度 | 基础 Tomasulo（无 ROB） | Tomasulo + ROB（Hardware Speculation） |
| :--- | :--- | :--- |
| **执行顺序** | 顺序发射 $\rightarrow$ 乱序执行 $\rightarrow$ **乱序完成** | 顺序发射 $\rightarrow$ 乱序执行 $\rightarrow$ **顺序提交** |
| **分支越界执行** | 禁止在先前分支解析前**启动执行** | 允许沿预测路径**完全执行并算出结果** |
| **异常模型** | **非精确异常** | **精确异常** |
| **重命名 Tag 来源** | 保留站编号（`Add1, Mult1, Load2`） | **ROB 表项编号**（`#1, #2, #3...`） |
| **保留站释放时机** | `Write Result`（写回 RF 后释放） | `Write Result`（写回 ROB 后释放） |
| **结果写回目的地** | CDB $\rightarrow$ `FP Registers` + RS + Store Buffer | CDB $\rightarrow$ **`ROB`** + RS |
| **Store 处理单元** | 独立的 `Store Buffers` | **合并入 `ROB`**，仅保留 `Load Buffers` |

---

#### 5.4.4 "Issue" → "Execute" → "Commit" Control Flow

引入 ROB 之后，Tomasulo 算法的指令生命周期由原来的 3 阶段正式扩展为 **4 阶段**：

**`In-order Issue` $\rightarrow$ `OoO Execute` $\rightarrow$ `Write Result` $\rightarrow$ `In-order Commit`**。

> 阅读如下的执行流程时，重点关注：
>
> - 消费者的操作数来源
> - 生产者的结果去向
> - R 型、Load、Store、Branch 四类指令的各阶段差异
> - 分支预测错误时的 Flush 机制

##### ① In-order Issue

我们省略取指前端（I-Cache + Branch Direction Preidiction + BTB），从 Issue 阶段开始讲起。

硬件从 Instruction Queue 队头**严格按程序顺序**取出一条指令，根据指令类型不同完成如下事务：

1. **普通 R 型指令（Base）**：必须同时满足两个条件才能发射，缺一不可：
    1. 对应功能单元有空闲的**保留站槽位 `r`**（`RS[r].Busy == No`）；
    2. **ROB 队尾有空闲表项 `b`**（`ROB[b].Busy == No`）。
    
    **填写 RS 和 ROB**：置 `RS[r].Busy = Yes`、`ROB[b].Busy = Yes`，并在 `ROB[b]` 中写入 `Type = Register`、`Dest = 目的寄存器号 rd`、`Ready = No`；同时在保留站内记录 **`RS[r].Dest = b`**，记住自己将来要向哪个 ROB 表项汇报结果。

    **隐式寄存器重命名**：在读取完所有源操作数状态后，更新寄存器状态表 **`Qi[rd] = b`**，指向自己的 ROB 编号 `b`。

2. **Load 指令**：同 R 型，需要有空闲的 **Load Buffer 槽位 `l`** 和 **ROB 表项 `b`**。`ROB[b]` 记录 `Type = Register`、`Dest = 目的寄存器号 rt`、`Ready = No`。同时更新寄存器状态表 **`Qi[rd] = b`**，指向自己的 ROB 编号 `b`。
3. **Store 指令**：由于原 Store Buffers 已并入 ROB，发射时**只需检查 ROB 队尾有空闲表项 `b`**。`ROB[b]` 记录 `Type = Store`、`Ready = No`，此时 Address 与 Data 均待填充。
4. **Branch 指令**：需要分配 **ROB 表项 `b`**，以及分支保留站/分支队列槽位（视具体微架构而定）。`ROB[b]` 记录 `Type = Branch`、`Ready = No`，同时记录取指阶段预测的方向与目标地址以供后续核对。

> *注*：
> 
> * *分支指令的预测结果在取指前端已经完成获取，不是在 Issue 阶段获取的。*
> * *仅 R 型和 Load 指令会修改架构寄存器，更新 `Qi`。Store 和 Branch 指令不修改架构寄存器，也就不会更新 `Qi`。*

**操作数来源填写**单独见下方卡片：

!!! Attention "操作数来源"
    对于指令的每一个源寄存器 $S$:

    - R 型指令有两个源寄存器 $S_1, S_2$；
    - Load 只需基址整数寄存器；
    - Store 需要基址寄存器与待存数据寄存器 $F_{src}$；
    - Branch 需要比较源寄存器
    
    硬件首先查询寄存器状态表 **`Qi[S]`**：

    * **来源 1：RF（`Qi[S]` 为空）**：说明当前 ROB 中没有任何尚未提交的指令会修改 $S$。硬件直接从 `FP Registers[S]` 经 `Operand buses` 读出稳定值，写入 `RS[r].Vj/Vk`
        * 注：对于 Store 的待存数据，则写入 Store 对应的临时数据字段或 `ROB[b].Value`），置 `Q = 0`。
    * **来源 2：ROB（`Qi[S] = h`，且 `ROB[h].Ready == Yes`）**：说明较早的指令 `h` **已经完成了 `Write Result` 但尚未到达 `Commit`**，结果正停留在 ROB 里。硬件不读寄存器堆里的过时旧值，而是直接从 **`ROB[h].Value`** 经 `Operand buses` 读取最新结果，写入 `RS[r].Vj/Vk`，置 `Qj/Qk = 0`。
    * **来源 3：CDB 广播（`Qi[S] = h`，且 `ROB[h].Ready == No`）**：说明生产者指令 `h` 仍在执行中。硬件将 **ROB 编号 `h`** 写入 `RS[r].Qj/Qk`
        * 注：若为 Store 的数据未就绪，则在 ROB 表项或对应数据等待逻辑中记录等待标签 `h`，后续在 Execute 阶段监听 CDB。

---

##### ② OoO Execute

**核心变化**：与基础 Tomasulo 不同，**即使这条指令前面还有尚未解析完成的 Branch 指令，只要其操作数就绪，就允许立刻启动执行，即 Speculative Execution**。

1. **普通 R 型指令**
    1. **操作数唤醒**：若 `Qj != 0` 或 `Qk != 0`，保留站 `RS[r]` 持续监听 CDB。一旦捕获到匹配标签 `h` 的广播 `(Tag = h, Value)`，立即锁存至 `Vj/Vk` 并清零 `Qj/Qk`。这一事务需要一次时钟边沿触发。
    2. **运算执行**：当 `Qj == 0 && Qk == 0` 且对应功能单元（FP Adder / Multiplier）空闲时，启动运算（需若干周期）。这一事务同样需要一次时钟边沿触发。
2. **Load 指令**
    1. **地址计算**：当基址寄存器就绪后，通过 **Address Unit** 计算有效地址 `EA = Base + Imm`，存入 **`LoadBuffer[l].A`**。
    2. **内存消歧与读内存**：在向 Memory Unit 发起读请求之前，硬件必须扫描 **ROB 中所有排在 `b` 之前（即程序顺序更早）的活跃 Store 表项**：
        * **有冲突（RAW）**：若存在任何更早的 Store **尚未算出有效地址**，或者其有效地址 **`ROB[earlier].Dest == LoadBuffer[l].A`**：Load 必须等待！若该更早的 Store 不仅地址匹配且待存数据已就绪，硬件也可直接将 `ROB[earlier].Value` 旁路转发给 Load。
        * **无冲突**：向 Memory Unit 发送 `Mem[EA]` 读请求。
3. **Store 指令（仅地址计算，绝不写内存！）**
    * 当基址寄存器就绪后，通过 **Address Unit** 计算有效地址 `EA = Base + Imm`，写入 **`ROB[b].Dest`**。
    * **关键区别**：Store 在 Execute 阶段**绝不能向 Memory Unit 发起请求**！因为此时 Store 可能**处于预测错误的分支路径上，写内存属于不可撤销操作**，必须推迟到 Commit 阶段。而 Load 指令可以在 EXE 阶段正常发起请求，因为有 ROB 保护。
4. **Branch 指令**
    1. **前端预测（Fetch / Issue 阶段完成）**：当取指单元遇到分支指令时，**Branch Direction Predictor（如 TAGE/BHT）** 预测跳转方向，**BTB** 提供预测的目标 PC，**RAS** 处理函数返回地址。流水线不停顿，直接沿着预测 PC 继续取指，并将后续指令送入 Instruction Queue 与 ROB。
    2. **后端执行解析（Execute 阶段完成）**：在 Branch 的操作数就绪后，执行单元计算真实的分支条件（Taken / Not Taken）和真实的跳转目标地址，并与取指时记录的预测结果比对，得出 **`Predicted Correct`（预测命中）** 或 **`Mispredicted`（预测错误）** 结论。

---

##### ③ Write Result

当功能单元或 Load Buffer 计算完成后，进入 Write Result 阶段。这里写的是 ROB。

1. **普通 R 型指令 & Load 指令**：
    1. 仲裁获得 **CDB** 使用权，在 CDB 上广播二元组：**`(ROB_Tag = b, Value = Result)`**。
       * **写入目标 1 — ROB**：`ROB[b].Value <= Result`，置 **`ROB[b].Ready <= Yes`**。（若有异常发生，仅在 `ROB[b]` 中标记异常标志位）
       * **写入目标 2 — 监听中的 RS 与 Store**：所有 `Qj == b` 或 `Qk == b` 的RS，以及正在等待标签 `b` 的 ROB 中 Store Entry，同步捕获 `Result`。
    2. **立即释放保留站 / Load Buffer**：置 `RS[r].Busy = No` 或 `LoadBuffer[l].Busy = No`。此时结果已经**安全转移到 ROB 中**。
2. **Store 指令**：
    * Store **不占用 CDB**。当其有效地址（`ROB[b].Dest`）和待写数据（`ROB[b].Value` 双双就绪时，置 **`ROB[b].Ready = Yes`**，**等待 Commit**。
* **Branch 指令**：
  * Branch **不通过 CDB 广播数值**。计算完成后直接更新 `ROB[b]` 的分支结果与**是否预测错误标志**，并置 **`ROB[b].Ready = Yes`**。

---

##### ④ In-oreder Commit

硬件持续监视 **ROB 队头指针 `head`** 所指向的指令 `ROB[head]`。只有当 **`ROB[head].Ready == Yes`** 时，才允许该指令提交（意味着排在它前面的一切指令都已安全提交，它不再是投机状态）。

**最高优先级：Precise Exeption 检查**
若 `ROB[head]` 带有异常标志，硬件**清空整个 ROB**，复位 `Qi` 表，保存 `ROB[head]` 的 PC 并跳转至操作系统异常处理程序——实现**精确异常**。

然后，才是分类提交逻辑:

1. **普通 R 型指令 & Load 指令**：
    1. 将 **`ROB[head].Value`** 正式写入 **`FP Registers[ROB[head].Dest]`**（对应图上的 `Reg #` 与 `Data` 端口）。
    2. **更新 `Qi` 状态表**：检查是否满足 **`Qi[rd] == head`**。
        * **若相等**：说明 ROB 中没有更年轻的指令要写同一个 `rd`，将 `Qi[rd]` 清零（`0`），表示最新值已落盘至 `FP Registers`。
        * **若不相等**：说明已有更年轻的指令把 `Qi[rd]` 改成了更年轻的 ROB 编号，因此**保持 `Qi[rd]` 不变**。
    3. 释放 `ROB[head]`（`Busy = No`），`head` 指针前移一格。
2. **Store 指令**：
    1. 将 **`ROB[head].Value`** 和 **`ROB[head].Dest`** 分别通过 `Store data` 和 `Store address` 端口送入 **`Memory Unit`**，**正式写入内存/D-Cache**。
    2. 释放 `ROB[head]`，`head` 指针前移。
3. **Branch 指令**：
    * **预测正确**：更新分支预测器（加固 BHT/TAGE 计数器），直接释放 `ROB[head]`，`head` 指针前移。
    * **预测错误（ROB Flush 策略）**：触发投机失败恢复！见下方

!!! Attention "分支预测错误的 ROB Flush"
    **标准策略（Commit-time Flush）**
    
    **时机**：等到预测错误的分支指令到达 **ROB 队头（`head`）准备 Commit 时**，才触发 Flush。此时分支之前的所有老指令早已全部 Commit 完毕，**`FP Registers` 里保存的正是该分支点 100% 精确的体系结构状态**！操作非常干净：
    
    1. 硬件粗暴地**清空整个 ROB、清空所有 RS、清空所有 Load Buffers、清空前端 Instruction Queue**；
    2. 同时将整个寄存器状态表 **`Qi` 全部清零**。因为没有任何老指令留在 ROB 里了，所有寄存器最新值都在 `FP Registers` 中，ROB 中的之前的值全是错误分支的值；
    3. 更新分支预测器/BTB，将取指 PC 重定向到**正确的分支目标地址**，重新开始取指发射。
    
    **缺点**：如果分支指令在 Execute 阶段第 5 周期就算错了，但它前面还有一条慢速 `DIV.D` 要第 30 周期才 Commit，**必须等这条 `DIV.D` 指令提交后，才能轮到分支指令 Commit**。硬件白白空等了 25 个周期才开始重启正确路径。

    ---

    **现代真实 OoO 处理器策略（Early Flush + Checkpoint）**

    **时机**：分支指令一在 **Execute 阶段** 发现预测错误，**不等到达 ROB 队头，立刻触发局部 Flush**！
    
    1. 保留 ROB 中排在该分支之前的老指令（`head` 到分支之间），仅把**分支之后（年轻于分支）的 ROB 表项、RS 槽位、Load Buffer 槽位及前端队列全部作废清空**；
    2. **关键难点——`Qi`（重命名映射表 RAT）不能直接清零**：因为此时分支前面还有老指令在 ROB 里没提交，如果清零 `Qi`，老指令的映射就丢了！为此，现代处理器在分支指令 **Issue** 时会顺手拍一张 `Qi` 表的**快照**，或从 ROB 尾部**逆向回滚修复** `Qi`。一旦发生 Early Flush，直接用该分支对应的快照覆盖恢复 `Qi` 表，并立即从正确 PC 重启取指。

---

##### Flow Summary

| 阶段 | 普通 R 型指令 | Load 指令 | Store 指令 | Branch 指令 |
| :--- | :--- | :--- | :--- | :--- |
| **1. Issue** | 占 RS + ROB；读 RF/ROB 或记 ROB Tag；改 `Qi[rd] = b` | 占 LoadBuf + ROB；读基址寄存器或记 Tag；改 `Qi[rt] = b` | **仅占 ROB**；读基址与待存数据或记 Tag；不改 `Qi` | 占 ROB 及分支槽位；读源操作数或记 Tag；记录预测结果 |
| **2. Execute** | 等 `Qj=Qk=0`，在 FP FU 中计算 | 算 EA 存 LoadBuf；**内存消歧**后读内存 | 算 EA 存入 **`ROB[b].Dest`**；**不写内存** | 比较源操作数，得出真实方向与目标，**判定是否命中** |
| **3. Write Result** | **CDB 广播 `(b, val)`** $\rightarrow$ 写 **`ROB[b].Value`** & 唤醒 RS/Store；**释放 RS**；| **CDB 广播 `(b, val)`** $\rightarrow$ 写 **`ROB[b].Value`** & 唤醒 RS/Store；**释放 LoadBuf**；| EA 与数据皆就绪后置 `ROB[b].Ready = Yes` | 记录预测正误标志，置 `ROB[b].Ready = Yes` |
| **4. Commit** | 写 `ROB.Value` $\rightarrow$ **`FP Regs[rd]`**；若 `Qi[rd]==head` 则清零 `Qi[rd]` | 写 `ROB.Value` $\rightarrow$ **`FP Regs[rt]`**；若 `Qi[rt]==head` 则清零 `Qi[rt]` | 写 `ROB.Value` $\rightarrow$ **`Memory[ROB.Dest]`** | 命中：直接释放；**错预测：Flush ROB/RS/Qi 并重定向 PC** |

#### 5.4.5 Tomasulo + ROB Example

本例采用 **8 项环形 ROB** 和 **Commit-time Flush**。每周期最多发射一条指令、通过 CDB 广播一个结果、提交一条指令。图中每一帧展示该 Cycle 结束时的状态，`#n` 表示 ROB 表项编号。

**指令流与初始状态：**

```asm
# 分支之前及分支本身
0x100: FMUL.D F0, F2, F4
0x104: MUL    X5, X6, X7
0x108: BNE    X5, X0, 0x140

# 预测路径
0x10C: FLD    F6, 0(X1)
0x110: FADD.D F8, F6, F2
0x114: FSD    F6, 8(X1)
0x118: FMUL.D F10, F0, F2
0x11C: FSUB.D F12, F6, F4
0x120: FLD    F14, 16(X1)   # 留在 Instruction Queue，未 Issue
0x124: FADD.D F16, F4, F2   # 留在 Instruction Queue，未 Issue

# 正确路径
0x140: FADD.D F10, F0, F2
0x144: FSD    F0, 8(X1)
0x148: FLD    F14, 8(X1)
0x14C: FADD.D F16, F14, F2
```

初始时，`X0 = 0`，`X1 = 0x200`，`X5 = 0`，`X6 = 2`，`X7 = 3`。浮点寄存器中，`F0 = 2`，`F2 = 3`，`F4 = 4`，`F6 = 1`，图中其余浮点寄存器初值为 `0`。内存初值为 `M[0x200] = 8`、`M[0x208] = 99`。

`BNE` 预测为 **Not Taken**，因此前端沿 `0x10C` 继续取指。分支依赖整数乘法产生的 `X5`。实际结果为 `X5 = 6`，因此分支 **Taken**，应跳转到 `0x140`。

**EXE 延迟：**

| 指令 | EXE 周期数 |
| --- | --- |
| `FMUL.D` | 10 |
| `MUL` | 6 |
| `FADD.D`、`FSUB.D` | 2 |
| `FLD` | 2 |
| `FSD` | 1 |
| `BNE` | 1 |

`EXE` 区间的起止 Cycle 均计入。

交互示例：

<iframe src="./viewer/tomasulo-rob-example/index.html" title="Tomasulo + ROB 逐 Cycle 示例" loading="lazy" style="display: block; width: 100%; aspect-ratio: 1400 / 1040; border: 0;"></iframe>

> [在独立页面查看](viewer/tomasulo-rob-example/index.html){ target="_blank" rel="noopener" }

!!! Note "关键帧分析"
    1. **Cycle 5–7: Register RAW 与 CDB 唤醒**
        - **Cycle 5** 发射的 `FADD.D` 发现 `Qi[F6] = #4`，而 Load 的 ROB 表项尚未就绪，因此记下 `Add1.Qj = #4`。
        - **Cycle 6** 发射的 Store 同样在 `Qdata` 记下 `#4`。
        - **Cycle 7**，Load 通过 CDB 广播 `(#4, 8)`，写入 `ROB[#4].Value`、释放 `Load1`，并同时填入 `Add1.Vj` 和 Store 的数据字段，清零两个等待标签。此时体系结构寄存器中的 `F6` 仍为 `1`。
    2. **Cycle 8–9: 直接从 ROB 取值，队头阻塞提交**
        - **Cycle 8** 发射 `FSUB.D` 时，`Qi[F6]` 仍指向 `#4`，但 `ROB[#4].Ready = Yes`，所以直接读出 `8`，填入 `Add2.Vj`，`Qj = 0`。此时 ROB 已满，`Head` 与 `Tail` 都是 `#1`，占用数为 `8/8`。
        - **Cycle 9**，整数乘法先广播 `(#2, 6)`，唤醒分支。队头的浮点乘法仍未就绪，故 `#2` 继续等待提交。
    3. **Cycle 10–14: 识别误预测，老指令按序提交**
        - 分支在 **Cycle 10** 用收到的 `X5 = 6` 判定实际跳转；
        - **Cycle 11** 将误预测结果记入 `ROB[#3]`。检测到误预测后，暂停新指令发射，已发射的指令继续执行。
        - **Cycle 12**，`#1` 和 `#8` 都等待 CDB，老指令 `#1` 先广播，`#8` 到 **Cycle 13** 才广播。最终，`#1` 与 `#2` 分别在 **Cycle 13**、**14** 将 `F0 = 12` 和 `X5 = 6` 提交到 RF，分支进入队头。
    4. **Cycle 15–16: Commit-time Flush 与重定向**
        - **Cycle 15**，队头分支触发 Flush。ROB、保留站、Load Buffers 和前端队列全部清空，仍在执行的 `Mul2` 被终止，`Qi` 归零。已提交的 `F0 = 12` 和 `X5 = 6` 保留，错路径 Store 的数据未提交，`M[0x208]` 仍为 `99`。前端重定向到 `0x140`。
        - **Cycle 16**，正确路径首条指令重新分配到 `ROB #1`。
    5. **Cycle 18–25: Memory RAW 与 Store-to-Load Forwarding**
        - **Cycle 18**，正确路径的 Store 得到地址 `0x208`
        - **Cycle 19** 将 `ROB[#2]` 标记为就绪，待存数据为 `12`。年轻的 Load 在 Cycle 19 算出同一地址，Cycle 20 从较老的 Store 表项转发取得 `12`，此时 `M[0x208]` 仍为 `99`。
        - **Cycle 21**，Store 提交后内存才更新为 `12`。同一周期，Load 广播 `(#3, 12)`，唤醒最后一条 `FADD.D`。
        - **Cycle 22**，Load 提交 `F14 = 12`，加法在 Cycle 25 提交 `F16 = 15`。

### 5.5 Summary

#### 5.5.1 Register WAW, WAR, RAW 的消除

——通过 **Tomasulo 算法**的**寄存器重命名机制**（核心硬件是 `Qi` Table 和 `RS`）消除。

概括来讲：**Tomasulo 算法本质上用更多的分布式寄存器池消除了寄存器数据冒险**。

!!! Example
    假设有如下指令序列：

    ```asm
    I0: MUL.D F5, F2, F4    ; RS / ROB 编号: Mult1
    I1: ADD.D F5, F3, F6    ; RS / ROB 编号: Add1
    I2: DIV.D F6, F7, F8    ; RS / ROB 编号: Div1
    I3: SUB.D F9, F6, F8    ; RS / ROB 编号: Add2
    ```

    数据依赖关系：

    - WAW: `I0 -> I1` (`F5`)
    - WAR: `I1 -> I2` (`F6`)
    - RAW: `I2 -> I3` (`F6`)

    1. **WAW: `I0 -> I1` (`F5`) 如何解决？**
        - 乘法指令 `I0` 通常晚于 `I1` 的 Issue 阶段给出结果，但是 `I1` 在 Issue 阶段发现：`Qi[F5] = Mult1`，**直接无视，覆写成：`Qi[F5] = Add1`**。因为 `I1` 指令**更加年轻**，它的结果**才是最终要写入** `F5` 的值。`I0` 的结果出来后，**发现 `Qi[F5] = Add1`，放弃写入**。
    2. **WAR: `I1 -> I2` (`F6`) 如何解决？**
        - `I1` 在 Issue 阶段根据 `Qi[F6]` **判定是直接从 RF 读还是监听 CDB**。
            - **如果是从 RF 读**，那么直接获取 `F6` 数据，此时 `I2` **甚至都还没 Issue**，不存在 WAR 危险。
            - **如果是从 CDB 监听**，**即使**我们假设 `I1` 写入的 `Qk` 标记的那条指令比 `I2` 更晚给出 `F6` 的结果也没关系，因为 `I1` **监听的是 **ROB 编号** 或者 **保留站编号**，而不是寄存器编号**。它必须跟 `Tag` 编号匹配后才会获取数据，而不是只看寄存器编号。因此，也不存在 WAR 危险。*“**我已经拿到新的指针了，你要写随便写，跟我没关系**”*。
    1. **RAW: `I2 -> I3` (`F6`) 如何解决？**
        - 触发指令 `I2` 通常晚于 `I3` 的 Issue 阶段给出结果，但是 `I3` 在 Issue 阶段发现：`Qi[F6] = Div1`，**直接监听 `Div1` 的 ROB 编号** **而不是胡乱读 `RF[F6]`**，等 `I2` 计算完成后通过 CDB 广播 `(Div1, F6)`，`I3` 才会获取到最新的 `F6` 值。因此，不存在 RAW 危险。

    **核心理解：只要经过了 Issue 阶段，指令保存的源数据指针就已经不再指向 RF 了，而是当时真正的源数据生产者**。

---

#### 5.5.2 Memory WAW, WAR, RAW 的消除

——通过 **ROB** 的**In-order Commit机制**消除。

概括来讲：**ROB 用严格的指令提交顺序约束约束内存操作**。

!!! Example
    假设有如下指令序列：

    ```asm
    I0: Store F2, 0(F5)     ; ROB 编号: ROB1
    I1: Store F3, 0(F5)     ; ROB 编号: ROB2
    I2: Load  F4, 0(F6)     ; ROB 编号: ROB3
    I3: Store F7, 0(F6)     ; ROB 编号: ROB4
    I4: Load  F8, 0(F6)     ; ROB 编号: ROB5
    ```

    数据依赖关系：

    - WAW: `I0 -> I1` (`0(F5)`)
    - WAR: `I2 -> I3` (`0(F6)`)
    - RAW: `I3 -> I4` (`0(F6)`)
    
    1. **WAW: `I0 -> I1` (`F5`) 如何解决？**
        - `I0` 和 `I1` 都是 Store 指令，且都要写入同一个内存地址 `0(F5)`。在 ROB 中，`I0` 的表项排在 `I1` 之前，因此即使 `I1` 先执行完成，它也**不能提交到内存**，必须等到 `I0` 提交后才能提交。因此不存在 WAW 危险。
    2. **WAR: `I2 -> I3` (`F6`) 如何解决？**
        - `I3` 是 Store 指令，它在 **Commit 阶段才会写入内存**，都等到 `I3` 能够提交的时候了，`I2` 肯定早就提交完数据（**写入寄存器**）并且离开 ROB 了，根本不可能有 WAR 危险。
    3. **RAW: `I3 -> I4` (`F6`) 如何解决？**
        - 这一种**稍微复杂一些**。硬件允许 `Load` 提前乱序读内存（不必傻等 `Store` 提交），但**前提是不能破坏 RAW 依赖**。为此 `Load` 指令在 EXE 第二步（**向 Memory Unit 发送内存读请求**）之前，硬件必须严格执行两条规则：
            - 检查 **ROB 中所有排在 `Load` 之前的 Store 指令**，确保**所有 Store 指令的有效地址都已经算出来了**，但凡有一条 Store 地址还没算出来，Load 就必须等待；
            - 检查 **ROB 中所有排在 `Load` 之前的 Store 指令** 的有效地址，确保**没有任何 Store 指令的有效地址与 Load 的有效地址冲突**：
                - **若有冲突**，则 Load 必须等待该 Store 提交后才能读内存。
                - **若无冲突**，`Load` 指令**可以越过这些 Store 指令，直接向 Memory Unit 发起读请求**。

#### 5.5.3 Summary on Tomasulo + ROB

将以上所有内容凝练成下面五句结论：

1. **`WAW, WAR -> register renaming / ROB`**：利用保留站及 ROB 提供的**动态重命名机制**，彻底消除了所有由寄存器名复用造成的假依赖。
2. **`RAW -> operand tracking / ROB`**：真数据依赖无法被消除，只能被严格遵守。Tomasulo 通过 RS 内的标签追踪（`Qj/Qk`，**约束寄存器操作**）与 ROB In-order Commit（**约束内存操作**），用硬件动态调度取代了静态流水线停顿。
3. **`RS <=> virtual registers (> registers)`**：**极具洞察力的一句等效**：从 ISA 层面看，体系结构寄存器数量极其有限；但在微架构底层，大量分布式的 **RS（以及 ROB）实质上构成了一个远大于架构寄存器数量的“虚拟/物理寄存器池”**。正是这个隐形池子，让处理器能够同时在流水线中维护**同一个架构寄存器在不同时间上的多个版本**。
4. **`CDB <=> bypass network`**：在简单流水线种，我们用 **Forwarding / Bypass** 这些静态硬连线处理数据冒险；而在多周期、多路径乱序处理器中，**执行延迟和目标都不确定**，**CDB 本质上就是一个由 Tag 寻址的动态、广播式全局旁路网络**。
5. **`In-order Issue -> OOO Execution -> In-order Commit`**：顺序发射保证控制流与依赖关系建立的正确性，乱序执行榨干功能单元利用率，顺序提交确保消灭冒险实现精确异常。

#### 5.5.4 Advantages & Disadvantages

##### 硬件动态调度的三大核心优势

1. **二进制可移植性**：静态调度一旦**换了一代微架构**（比如功能单元延迟改了、发射宽度变了），旧代码的调度顺序就不再最优，往往需要重新编译或维护多套二进制；动态调度由硬件在运行时实时适配，天然兼容所有历史二进制程序。
2. **解决编译期未知依赖**：
    * **指针别名问题**：编译期算不出两个指针是否指向同一地址，只能保守放弃重排；硬件在运行时拿到精确有效地址即可安全放行。
    * **数据依赖分支**：硬件配合动态分支预测和 ROB 投机执行轻松跨越分支边界。
    * **动态链接**：现代程序大量调用动态链接库（`.so` / `.dll`），编译期根本看不到跨库边界的代码全貌，**静态调度无从下手，动态调度却能无缝跨函数调用窗口调度**。
3. **容忍不可预测的延迟**：典型代表就是 **Cache Miss**（同一条 `L.D` 指令，命中时只要 3 周期，缺失时要 200 周期）。编译器在编译期**根本不可能猜出哪次访存会 Miss**，只有硬件动态调度能现场随机应变。

##### 硬件动态调度的两大代价

1. **Substantial increase in hardware complexity**：需要大量硅片面积、高功耗的 CAM/ROB/唤醒选择逻辑，且功能验证复杂度呈指数级上升。
  
    > *注：这也是为什么在功耗极度受限的早期嵌入式核、或以吞吐为王的 GPU/DSP 中，往往刻意舍弃复杂乱序调度，转而回归简单顺序流水线或编译器静态调度的原因。*

2. **Complicates exceptions**：不加 ROB 时会引发 Inprecise Exception。即便加了 ROB，为了支持在任意投机深度下发生异常或分支误预测时的精准现场还原与回滚，**硬件控制状态机依然非常庞杂**。
