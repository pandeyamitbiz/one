// Renders Ziko's face into resources/icon.png (512) and resources/tray.png (32). Run: node scripts/make-icons.cjs
const { chromium } = require('playwright')
const path = require('path')

function se(cx, cy, a, b, n, steps = 96) {
  const p = []
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t)
    p.push(`${(cx + a * Math.sign(c) * Math.abs(c) ** (2 / n)).toFixed(2)},${(cy + b * Math.sign(s) * Math.abs(s) ** (2 / n)).toFixed(2)}`)
  }
  return `M${p.join('L')}Z`
}
const svg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 6 180 180" width="${size}" height="${size}">
<defs><radialGradient id="g" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#fff"/><stop offset=".7" stop-color="#ECE8E1"/><stop offset="1" stop-color="#CFC8BE"/></radialGradient></defs>
<line x1="100" y1="62" x2="100" y2="38" stroke="#9aa3b2" stroke-width="6" stroke-linecap="round"/>
<circle cx="100" cy="30" r="10" fill="#FF5C8A"/>
<rect x="22" y="102" width="16" height="30" rx="7" fill="#C9C2B8"/><rect x="162" y="102" width="16" height="30" rx="7" fill="#C9C2B8"/>
<path d="${se(100, 120, 72, 58, 3.4)}" fill="url(#g)" stroke="#b9b1a6" stroke-width="2"/>
<path d="${se(100, 116, 56, 36, 4)}" fill="#14161c"/>
<rect x="69" y="101" width="18" height="30" rx="9" fill="#49E6FF"/><rect x="113" y="101" width="18" height="30" rx="9" fill="#49E6FF"/>
</svg>`

;(async () => {
  const b = await chromium.launch()
  const p = await b.newPage()
  for (const [name, size] of [['icon.png', 512], ['tray.png', 32], ['tray@2x.png', 64]]) {
    await p.setViewportSize({ width: size, height: size })
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg(size)}</body></html>`)
    await p.screenshot({ path: path.join(__dirname, '..', 'resources', name), omitBackground: true })
  }
  await b.close()
})()
