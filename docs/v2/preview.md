# 标智通 V2 三人联调预览

以下截图来自合并后的 1762ff3，使用合成材料。点击图片可放大查看。

## 质检结果

招标要求至少 3 年质保，投标只承诺 2 年。选中问题后可对照两侧原文，确认问题或加入整改。

![质保期负偏离及证据](review.png)

## 模拟评标

本例只有价格评分条款，缺少报价数据，系统保留待核状态。

![价格评分待核对](score.png)

## 重点审查

![重点规则配置](rules.png)

## 在本机试用

使用 Node.js 24，在新的目录执行以下命令，打开终端给出的地址并点击“体验示例”。

```bash
git clone --branch main https://github.com/72621/team-project.git bzt-demo
cd bzt-demo/web
npm ci
npm run dev
```
