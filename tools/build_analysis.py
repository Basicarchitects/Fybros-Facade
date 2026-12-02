# Build the self-contained analysis page: page.tpl.html + model.js + app.js + render -> fybros-f4-sun-heat.html
import base64, pathlib
d = pathlib.Path(__file__).resolve().parent.parent / 'docs' / 'analysis'
t = (d / 'page.tpl.html').read_text(encoding='utf-8')
t = t.replace('{{RENDER}}', base64.b64encode((d / 'f4_render.jpg').read_bytes()).decode())
t = t.replace('{{MODEL}}', (d / 'model.js').read_text(encoding='utf-8'))
t = t.replace('{{APP}}', (d / 'app.js').read_text(encoding='utf-8'))
(d / 'fybros-f4-sun-heat.html').write_text(t, encoding='utf-8')
print('built', d / 'fybros-f4-sun-heat.html', len(t))
