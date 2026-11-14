# Artifact版のHTMLを、デモの束（dist-demo）から組み立てる。
import pathlib, sys
here = pathlib.Path(__file__).parent
root = here.parent.parent
dist = root / 'dist-demo'
js = (dist / 'entry.js').read_text()
css = (dist / 'entry.css').read_text()
assert '</script' not in js.lower(), 'script close tag in bundle'
overrides = """
/* Artifactの枠に合わせた上書き。層の外に置くので、各部品の層より優先される。 */
:root { color-scheme: dark; }
html, body { height: 100%; }
body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--color-background);
  color: var(--color-text);
  padding-left: max(16px, env(safe-area-inset-left, 0px));
  padding-right: max(16px, env(safe-area-inset-right, 0px));
}
#app { flex: 1; min-height: 0; }
.screen { height: 100%; }
.bar, .list-tools, .posts, .composer-wrap, .new-thread { padding-inline: 0; }
.thread-item { padding-inline: 0; }
.demo-note {
  margin: 0;
  padding-block: 0.5rem;
  border-bottom: 1px solid var(--color-rule);
  color: var(--color-text-tertiary);
  font-size: 0.75rem;
  line-height: 1.4;
  text-align: center;
}
"""
html = f"""<title>スレッド試作</title>
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="theme-color" content="#000000">
<style>
{css}
{overrides}
</style>
<p class="demo-note" lang="ja">デモです。エージェントの返事は自動の例文です。</p>
<div id="app" lang="ja"></div>
<script src="https://cdn.jsdelivr.net/npm/marked@16.4.1/lib/marked.umd.js"></script>
<script src="https://cdn.jsdelivr.net/npm/dompurify@3.3.0/dist/purify.min.js"></script>
<script type="module">
{js}
</script>
"""
(root / 'demo' / 'itoguchi.html').write_text(html)
print(len(html))
