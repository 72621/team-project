# 云海市智慧校园项目

仅合成材料。Node 24 可直接从 web/audit/phase3/demo.js 导入 minimalDemo() 的文档数组或 cloudProject() 的独立 V1 项目。后者仅初始化，不写库、不计算结果。I 在 App.vue 仅向示例项目集合追加项目，Workspace.vue 正常执行后保存。切版时以 nextDemo(p) 替换当前示例并重新挂载 Workspace，完成一次执行再进入下一版。仅用于标准演示流程，切版会重置工作稿、配置和 AI 状态，保留 runs，分支试改请另建示例。demoBundle(v) 提供 docs、assets 和 policies，资产目录不能作为已提交投标文件参与计分。

固定日期 2026-06-30，固定编号种子 290621。文档 ID 仅在项目内有效，原件按项目、docId、revision 取值。扫描页为合成转录，空页为已核对的无正文页，保留 blank 单元和原因。实际上传的未知页仍需 B 解析。PDF 框为全行排版框，非逐字 OCR。Office 为结构位置。

在仓库根目录运行以下命令。生成器使用 Python 3.13，默认扫描字体为 Windows 微软雅黑，可用 DEMO29_FONT 指定中文字体。生成 output/demo29/V1 至 V3，每版含招标、澄清、参数、评分办法和六份投标文件，另有 assets 下五份本地合同档案及 manifest.json。材料不含测试答案。

```powershell
python -m pip install reportlab==5.1.0 Pillow==11.3.0 openpyxl==3.1.5 python-docx==1.2.0
python tools/demo29/generate.py
$env:DEMO29_REPORT='1'
node --test --test-reporter=spec web/test/demo29.test.mjs | Where-Object { $_ -like '{*' } | Set-Content output/demo29/comparison.jsonl
```

每行对应一版。expected 为逐问题状态和理由，hit、miss 按独立问题计，duplicates 列出同一问题的全部报警键。falsePositive 为清单外明确不符合，uncertain 单列清单外证据不足，含缺报价等合理提示。人工待核不作确定报警。修改输入后用 demoProject(docs) 重新提取再执行，勿直接复用旧规则。
