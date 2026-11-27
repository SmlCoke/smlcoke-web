# DLP in Vector, SIMD, and GPU Architectures

## I. Introduction

- **SIMD(Single Instruction Multiple Data)** 架构能够充分利用**Data-Level-Parallelism**，主要应用于以下场景：
    - 基于矩阵运算的科学计算领域（matrix-oriented）
    - 处理媒体内容的图像和音频处理器（media-oriented）
- 相比 **MIMD (Multiple Instruction Multiple Data)** 架构，SIMD 具有更高的能源效率：
    - 每次执行数据操作时，只需要**获取一条指令**
    - 这一特性使得 SIMD 非常适合应用于个人移动设备
- SIMD 架构允许程序员继续保持**顺序化的编程思维**

SIMD Parallelism 类型：

- Vector Architectures
- SIMD extensions
- GPUs

## II. Vector Architectures

### 2.1 Introductions

- 始于1960年初, 基本思想：将多组数据元素读入“向量寄存器”，对这些寄存器执行运算，将结果**分散**写回内存
- 解决功耗瓶颈：以低复杂度实现高性能
- **无需检查向量内部的依赖关系**
- 多样性：64b x 64 = 32b x 128 = 16b x 256 = 8b x 512——多样的向量切分方式
- 将晶体管用在有用的地方
- 只要存在数据级并行性(DLP)

### 2.2 Execution Base Model: VMIPS

**VMIPS** 处理器示例架构：

![alt text](assets/image.webp)

向量处理器核心结构：

- **Vector Registers**
    - 每一个 Register 包含 64 个元素，每个元素 64 bit。
    - 多个 Register 行
    - RF has 16 read and 8 write ports
- Vector Functional Units
    - Fully Pipelined
    - Data and control hazards are detected


问题：

1. Stride/Memory bank 处提到的 "Memory Bank" 是否与 DRAM 层级中的 Bank 是同一概念。