"""Regression checks for code colors, copy text, and Material blog rendering."""

from pathlib import Path
import os
import tempfile
from types import SimpleNamespace
import unittest
import xml.etree.ElementTree as ET

from markdown import Markdown
from mkdocs.commands.build import build
from mkdocs.config import load_config
from mkdocs.exceptions import PluginError
import yaml

from mkdocs_code_colors import CodeColorExtension, on_config


ROOT = Path(__file__).resolve().parents[1]
FENCE = "`" * 3


def render(source, enabled=True):
    extensions = ["attr_list", "admonition", "pymdownx.highlight", "pymdownx.superfences"]
    if enabled:
        extensions.append(CodeColorExtension())
    return Markdown(extensions=extensions, extension_configs={
        "pymdownx.highlight": {
            "line_spans": "__span", "anchor_linenums": True,
            "pygments_lang_class": True,
        }
    }).convert(source)


def code_text(html):
    pre = html[html.index("<pre>"):html.rindex("</pre>") + len("</pre>")]
    return "".join(ET.fromstring(pre).find(".//code").itertext())


class CodeColorTests(unittest.TestCase):
    def test_cross_token_match_and_html_entities_keep_original_code(self):
        code = "if (x < 2 && y > 0) return 1;"
        source = f'{FENCE}c {{data-red-text="1:x < 2 && y > 0"}}\n{code}\n{FENCE}'
        original = render(source, enabled=False)
        colored = render(source)
        root = ET.fromstring(colored)
        marks = root.findall('.//span[@class="code-color-red"]')
        self.assertGreater(len(marks), 1)
        self.assertEqual("".join(mark.text for mark in marks), "x < 2 && y > 0")
        self.assertEqual(code_text(colored), code_text(original))
        original_code = ET.fromstring(original[original.index("<pre>"):original.rindex("</pre>") + len("</pre>")])
        self.assertEqual([node.attrib for node in root.iter() if "id" in node.attrib],
                         [node.attrib for node in original_code.iter() if "id" in node.attrib])
        for token in ["k", "n", "o", "mi"]:
            self.assertEqual(len(root.findall(f'.//span[@class="{token}"]')),
                             len(original_code.findall(f'.//span[@class="{token}"]')))

    def test_repeated_text_unicode_and_colon(self):
        code = 'print("地址:a&b", "地址:a&b")'
        source = f'{FENCE}python {{data-red-text="1:地址:a&b"}}\n{code}\n{FENCE}'
        output = render(source)
        marks = ET.fromstring(output).findall('.//span[@class="code-color-red"]')
        self.assertEqual("".join(mark.text for mark in marks), "地址:a&b地址:a&b")
        self.assertEqual(code_text(output), code + "\n")

    def test_quotes_and_entity_names_in_target_are_literal(self):
        code = 'print("&not;", "<&>")'
        source = f"{FENCE}python {{data-red-text='1:\"&not;\"'}}\n{code}\n{FENCE}"
        output = render(source)
        marks = ET.fromstring(output).findall('.//span[@class="code-color-red"]')
        self.assertEqual("".join(mark.text for mark in marks), '"&not;"')
        self.assertEqual(code_text(output), code + "\n")

    def test_multiple_blocks_nesting_and_line_number_start(self):
        source = f'''!!! note "Colors"

    {FENCE}text {{.code-red hl_lines="2" data-red-text="2:needle" linenums="10"}}
    unchanged
    needle needle
    {FENCE}

{FENCE}text {{data-red-text="1:second"}}
second
{FENCE}
'''
        output = render(source)
        root = ET.fromstring("<root>" + output + "</root>")
        self.assertEqual(len(root.findall('.//span[@class="code-color-red"]')), 3)
        self.assertEqual(len(root.findall('.//span[@class="hll"]')), 1)
        self.assertIn("code-red", output)

    def test_unmarked_blocks_and_literal_examples_are_identical(self):
        source = f'''{FENCE}python
print("data-red-text")
{FENCE}

{FENCE}`markdown
{FENCE}python {{data-red-text="99:missing"}}
print("example")
{FENCE}
{FENCE}`
'''
        self.assertEqual(render(source), render(source, enabled=False))

    def test_invalid_rules_stop_rendering(self):
        for rule in ["0:x", "bad:x", "1:", "1", "2:x", "1:missing"]:
            with self.subTest(rule=rule), self.assertRaisesRegex(PluginError, "data-red-text"):
                render(f'{FENCE}text {{data-red-text="{rule}"}}\nx\n{FENCE}')

    def test_config_reload_registers_only_once(self):
        config = SimpleNamespace(markdown_extensions=["attr_list"])
        on_config(config)
        on_config(config)
        self.assertEqual(sum(isinstance(item, CodeColorExtension)
                             for item in config.markdown_extensions), 1)

    def test_material_blog_excerpt_and_post(self):
        with tempfile.TemporaryDirectory(prefix="smlcoke-code-colors-") as temp:
            root = Path(temp)
            posts = root / "docs/blog/posts"
            posts.mkdir(parents=True)
            (root / "docs/blog/index.md").write_text("# Blog\n", encoding="utf-8")
            (posts / "example.md").write_text(
                f'---\ndate: 2026-11-30\n---\n\n# Example\n\n'
                f'{FENCE}python {{data-red-text="1:print"}}\nprint(1)\n{FENCE}\n',
                encoding="utf-8",
            )
            config = root / "mkdocs.yml"
            config.write_text(yaml.safe_dump({
                "site_name": "Code colors", "theme": {"name": "material"},
                "hooks": [str(ROOT / "scripts/mkdocs_code_colors.py")],
                "plugins": ["blog"],
                "markdown_extensions": [
                    "attr_list", {"pymdownx.highlight": {"line_spans": "__span"}},
                    "pymdownx.superfences",
                ],
            }), encoding="utf-8")
            previous_cwd = Path.cwd()
            os.chdir(root)
            try:
                build(load_config(str(config), strict=True))
            finally:
                os.chdir(previous_cwd)
            excerpt = (root / "site/blog/index.html").read_text(encoding="utf-8")
            post = (root / "site/blog/2026/11/30/example/index.html").read_text(encoding="utf-8")
            self.assertIn('class="code-color-red">print</span>', excerpt)
            self.assertIn('class="code-color-red">print</span>', post)


if __name__ == "__main__":
    unittest.main()
