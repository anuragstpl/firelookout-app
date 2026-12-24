# Fire Lookout's icon: a lookout tower on a ridge with a curl of smoke, on sunset orange.
import cairosvg

BG = "#E8834A"

def art(scale=1.0, mono=False, scene=True, fg=True):
    s = scale
    X = lambda v: 512 + (v - 512) * s
    W = lambda v: v * s
    p = []
    if not mono and scene:
        p.append(f'<circle cx="{X(300)}" cy="{X(330)}" r="{W(120)}" fill="#F8D9A8"/>')
        p.append(f'<path d="M{X(0)} {X(760)} L{X(260)} {X(600)} L{X(470)} {X(700)} L{X(720)} {X(560)} L{X(1024)} {X(720)} V{X(1024)} H{X(0)} Z" fill="#7C9A5A"/>')
        p.append(f'<path d="M{X(0)} {X(880)} L{X(90)} {X(760)} L{X(180)} {X(880)} L{X(260)} {X(780)} L{X(350)} {X(900)} V{X(1024)} H{X(0)} Z M{X(1024)} {X(860)} L{X(930)} {X(740)} L{X(840)} {X(870)} L{X(760)} {X(790)} L{X(690)} {X(900)} V{X(1024)} H{X(1024)} Z" fill="#3F5A35"/>')
    if not fg:
        return "".join(p)
    ink = "#ffffff" if mono else "#3A2416"
    # tower legs and cabin
    p.append(f'<path d="M{X(440)} {X(960)} L{X(470)} {X(470)} M{X(584)} {X(960)} L{X(554)} {X(470)} M{X(452)} {X(760)} L{X(572)} {X(640)} M{X(572)} {X(760)} L{X(452)} {X(640)}" stroke="{ink}" stroke-width="{W(26)}" stroke-linecap="round" fill="none"/>')
    p.append(f'<rect x="{X(410)}" y="{X(360)}" width="{W(204)}" height="{W(120)}" fill="{ink}"/>')
    if not mono:
        p.append(f'<rect x="{X(436)}" y="{X(384)}" width="{W(152)}" height="{W(58)}" fill="#F8D9A8"/>')
    p.append(f'<path d="M{X(380)} {X(370)} L{X(512)} {X(270)} L{X(644)} {X(370)} Z" fill="{ink}"/>')
    # smoke curl
    p.append(f'<path d="M{X(780)} {X(560)} C{X(740)} {X(470)} {X(830)} {X(420)} {X(790)} {X(330)} S{X(800)} {X(200)} {X(840)} {X(150)}" stroke="{"#ffffff" if mono else "#6B5C52"}" stroke-width="{W(46)}" stroke-linecap="round" fill="none" opacity="{1 if mono else 0.85}"/>')
    return "".join(p)

def svg(body, bg=None):
    b = f'<rect width="1024" height="1024" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">{b}{body}</svg>'

files = {"icon.svg": svg(art(1.0), BG), "icon-fg.svg": svg(art(0.68, scene=False)), "icon-bg.svg": svg(art(1.0, fg=False), BG), "icon-mono.svg": svg(art(0.68, mono=True))}
for name, content in files.items():
    open(name, "w").write(content)
    cairosvg.svg2png(bytestring=content.encode(), write_to=name.replace(".svg", ".png"), output_width=1024, output_height=1024)
cairosvg.svg2png(bytestring=files["icon.svg"].encode(), write_to="play-icon-512.png", output_width=512, output_height=512)
print("ok")
