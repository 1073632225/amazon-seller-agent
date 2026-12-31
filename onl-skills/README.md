# ONL 自主技能源码库

15 个独立领域合集、166 个差异化工作流模块。仓库只包含 ONL 已编写的工作流定义、运行时、工具和测试；原始项目链接及版本仅作来源署名，不纳入上游软件源码或密钥。版权、许可及第三方依赖不随本库自动转让。

## 使用
每个 `skills/onl-*-v2/` 是独立可移植的技能目录。Python 3.10+ 标准库即可运行本地工作流工具（具体外部服务须另行授权）。

```sh
python skills/onl-ecommerce-selection-v2/scripts/run.py list
python skills/onl-ecommerce-selection-v2/scripts/run.py plan 44
python skills/onl-ecommerce-selection-v2/scripts/run.py audit 44 evidence.json
python -m unittest discover -s tests -v
```

plan 输出实际步骤、输入、检查和模板；audit 对输入、执行记录与验收证据进行结构校验，未填、未通过或未证实的项目不可通过。通过只是记录齐全且声明通过，不代表事实已被外部独立核实。各领域计算工具只处理提供的数据，没有默认网络调用、自动付款、发布或账号操作。真实任务须由智能体依据用户授权执行；视频、图片、实时数据、硬件实测等能力需接入实际服务或环境，不是本地脚本自动生成。不得把流程计划或样例当实测结果。

## 结构
- SKILL.md：触发与执行规则
- references/specs/：每个模块独立的机器可读源码
- scripts/run.py：计划生成、证据校验、领域计算入口
- scripts/domain_tools.py：各领域的实用计算与数据校验
- tests/：离线回归和边界条件测试
- 目录.json：166 项模块索引

本版本按用户指定维护在公开仓库的独立源码分支，未来不得未经明确授权公开新增私人数据或密钥。
