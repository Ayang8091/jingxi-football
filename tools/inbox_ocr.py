#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
截图数据池 OCR 助手：调用 ocr-extractor-zh 技能的 Vision 引擎识别单张图片，
输出逐行结构化 JSON（text/confidence/alternatives/box），供 Node 编排层抽取赛事。

用法：python3 tools/inbox_ocr.py <图片路径>
输出：stdout 一个 JSON 对象（成功）；失败时 stderr + 非 0 退出码。

为什么包一层而不直接用 ocr_cli.py：CLI 的 --to json 只输出 text，
不输出逐行置信度/候选；逐行数据是「低置信度标记 + 人工复核」的依据，
必须直接调用技能底层 recognize() -> OcrResult.as_dict()。
"""
import os
import sys
import json

SKILL_DIR = os.environ.get(
    'OCR_SKILL_DIR',
    os.path.expanduser('~/.workbuddy/skills/ocr-extractor-zh')
)
SCRIPTS = os.path.join(SKILL_DIR, 'scripts')
LIB = os.path.join(SCRIPTS, '_lib')
for p in (SCRIPTS, LIB):
    if p not in sys.path:
        sys.path.insert(0, p)


def main():
    if len(sys.argv) < 2:
        print(json.dumps({'ok': False, 'error': '缺少图片路径'}, ensure_ascii=False))
        return 2
    image = sys.argv[1]
    if not os.path.isfile(image):
        print(json.dumps({'ok': False, 'error': '图片不存在: ' + image}, ensure_ascii=False))
        return 2
    try:
        import ocr as ocrlib
    except Exception as e:
        print(json.dumps({'ok': False, 'error': 'OCR 技能不可用: ' + str(e)}, ensure_ascii=False))
        return 3
    try:
        result = ocrlib.recognize(image, engine='vision', languages=['zh-Hans', 'en-US'])
        payload = result.as_dict()  # {engine, lineCount, language, averageConfidence, meta, lines[]}
        # lines 每行含 text/confidence/alternatives/box；Vision 的 confidence 是候选差异度
        payload['ok'] = True
        payload['image'] = os.path.basename(image)
        payload['text'] = result.text
        # 不确定性统计：alternatives 非空 或 confidence<0.5 视为需复核行
        lines = payload.get('lines', [])
        uncertain = [ln for ln in lines
                     if ln.get('alternatives') or
                     (ln.get('confidence') is not None and ln['confidence'] < 0.5)]
        payload['uncertainCount'] = len(uncertain)
        payload['uncertainRatio'] = round(len(uncertain) / len(lines), 4) if lines else 1.0
        print(json.dumps(payload, ensure_ascii=False))
        return 0
    except Exception as e:
        print(json.dumps({'ok': False, 'error': '识别失败: ' + str(e)}, ensure_ascii=False))
        return 4


if __name__ == '__main__':
    sys.exit(main())
