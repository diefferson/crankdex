// Render documentation layouts with unmodified simulator screenshots inside a vector frame.
// Run from the repository root with rsvg-convert (librsvg) on PATH.
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'

const shots = ['home', 'sessions', 'pinned', 'chat', 'question', 'menu', 'voice', 'upload', 'review', 'approval', 'done', 'error']
const gradient = (name, colors, angle = '') =>
  `<linearGradient id="${name}" ${angle}>${colors.map((color,i) =>
    `<stop offset="${i/(colors.length-1)}" stop-color="${color}"/>`).join('')}</linearGradient>`
const down = 'x2="0" y2="1"'
const defs = [
  gradient('shell',['#ffe174','#ffd43c','#ffcc27','#ffc31b'],'x2=".35" y2="1"'),
  gradient('edge',['#e6ae16','#e9a308','#b97902'],down),
  gradient('key',['#3e4041','#202223','#151618'],down),
  gradient('rim',['#bb8104','#d99800','#fff391'],down),
  gradient('bezel',['#242626','#111314','#202123'],'x2=".6" y2="1"'),
  gradient('steel',['#686867','#dedfdc','#fff','#b0b4b3','#7c8184','#e9eae6','#686867']),
  gradient('grip',['#e2a100','#ffcf30','#ffe16e','#ffcb20','#f9ae00','#c78000'], down),
  '<filter id="shadow" x="-.3" y="-.4" width="1.6" height="1.8"><feGaussianBlur stdDeviation="10"/></filter>',
].join('')
const dpad = 'M-17 -53 Q-17 -57 -13 -57 H13 Q17 -57 17 -53 V-17 H53 Q57 -17 57 -13 V13 Q57 17 53 17 H17 V53 Q17 57 13 57 H-13 Q-17 57 -17 53 V17 H-53 Q-57 17 -57 13 V-13 Q-57 -17 -53 -17 H-17Z'
const key = (x, letter) => `<g transform="translate(${x} 421)">
  <circle r="33" fill="url(#rim)"/><circle r="30" fill="#101112"/>
  <circle cy="-3" r="28.5" fill="url(#key)" stroke="#090a0a"/>
  <path d="M-25 -15 A28 28 0 0 1 25 -15" fill="none" stroke="#777" stroke-width="1.4"/>
  <text fill="#f9f9f5" font-family="Arial,sans-serif" font-size="24" font-weight="bold" text-anchor="middle" y="5">${letter}</text>
</g>`
function device(name) {
  const png = fs.readFileSync('docs/'+name+'.png')
  if (png.readUInt32BE(16)!==400 || png.readUInt32BE(20)!==240) throw Error(name)
  return `<g>
  <g filter="url(#shadow)" opacity=".22" fill="#342a10">
    <rect x="2" y="17" width="520" height="508" rx="36"/>
    <rect x="519" y="160" width="29" height="169" rx="10"/>
  </g>
  <rect x="421" y="-5" width="54" height="12" rx="5" fill="#e19503"/>
  <rect x="513" y="148" width="39" height="26" rx="4" fill="#656765"/>
  <rect x="520" y="148" width="31" height="25" rx="4" fill="url(#steel)" transform="rotate(90 535 160)"/>
  <rect x="533" y="141" width="19" height="191" rx="9" fill="url(#steel)" stroke="#858887"/>
  <rect x="545" y="309" width="24" height="14" rx="2" fill="#858482"/>
  <rect x="554" y="301" width="63" height="30" rx="5" fill="url(#grip)" stroke="#d69608"/>
  <path d="M559 305 H612" stroke="#fff7bf" stroke-width="2" opacity=".6"/>
  <rect y="3" width="520" height="508" rx="34" fill="url(#edge)"/>
  <rect x="1" y="1" width="518" height="504" rx="33" fill="url(#shell)" stroke="#efb217" stroke-width="2"/>
  <rect x="3" y="3" width="514" height="499" rx="31" fill="none" stroke="#fff4af" stroke-width="3" opacity=".58"/>
  <rect x="15" y="15" width="443" height="328" rx="19" fill="#ffec93"/>
  <rect x="15" y="14" width="443" height="327" rx="19" fill="url(#bezel)" stroke="#0b0b0c"/>
  <rect x="34" y="33" width="404" height="244" rx="3" fill="#070909"/>
  <image x="36" y="35" width="400" height="240" image-rendering="optimizeSpeed" xlink:href="data:image/png;base64,${png.toString('base64')}"/>
  <text x="236" y="318" text-anchor="middle" fill="#efeee6" font-family="Arial,sans-serif" font-weight="bold" font-size="30" letter-spacing="-1.6">playdate</text>
  <g transform="translate(488 48)">
    <circle r="17" fill="url(#rim)"/><circle r="14" fill="#f9c21c" stroke="#e2a312"/>
    <path d="M-6 -4 H6 M-6 0 H6 M-6 4 H6" fill="none" stroke="#3c3417" stroke-width="2" stroke-linecap="round"/>
  </g>
  ${Array.from({length:24},(_,i)=>`<rect x="483" y="${83+i*9}" width="10" height="4" rx="2" fill="#483c1b"/>`).join('')}
  <circle cx="488" cy="323" r="2.7" fill="#292421"/>
  <g transform="translate(97 421)">
    <path d="${dpad}" fill="url(#rim)" stroke="url(#rim)" stroke-width="9"/>
    <path d="${dpad}" fill="#090a0a" stroke="#090a0a" stroke-width="3.5"/>
    <path d="${dpad}" transform="translate(0 -3)" fill="url(#key)" stroke="#393939"/>
    <circle cy="-3" r="11" fill="#111315" stroke="#393a39"/>
    ${[0,90,180,270].map(a=>`<path transform="translate(0 -3) rotate(${a})" d="M0 -46 L-6 -37 H6Z" fill="#090b0c"/>`).join('')}
  </g>
  ${key(341,'B')}${key(438,'A')}
</g>`
}
function render(name,w,h,content) {
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${2*w}" height="${2*h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${content}</svg>`
  execFileSync('rsvg-convert',['-o','docs/mockups/'+name+'.png'],{input:doc})
}
fs.mkdirSync('docs/mockups',{recursive:true})
for (const name of shots) render(name,668,582,`<g transform="translate(28 26)">${device(name)}</g>`)
