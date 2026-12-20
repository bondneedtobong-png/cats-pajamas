// Interactive host drawn in the club palette. Eyelids, ears and bell move independently.
export default function Host({done}){
  return <svg className="host-cat" viewBox="0 0 600 540" aria-hidden="true" fill="var(--bg3)" strokeLinejoin="round" strokeLinecap="round">
    <defs>
      <radialGradient id="light"><stop stopColor="var(--gold)" stopOpacity=".34"/><stop offset="1" stopColor="var(--bg)" stopOpacity="0"/></radialGradient>
      <linearGradient id="brass" x2="1" y2=".2"><stop stopColor="var(--gold)"/><stop offset=".45" stopColor="var(--text)"/><stop offset=".6" stopColor="var(--gold-hover)"/><stop offset="1" stopColor="var(--gold)"/></linearGradient>
      <linearGradient id="fur" x2=".4" y2="1"><stop stopColor="var(--bg2)"/><stop offset=".68" stopColor="var(--bg3)"/></linearGradient>
      <g id="lamp" stroke="var(--gold)" strokeWidth="2">
        <path d="M0 0V92"/><circle cy="154" r="98" fill="url(#light)" stroke="none"/>
        <path d="M-12 95H12L32 147H-32Z" fill="url(#brass)"/><path d="M-22 147L-9 95M22 147L9 95M-29 155H29M-8 162H8"/>
        <circle cy="87" r="4" fill="var(--gold-hover)"/>
      </g>
      <g id="eye">
        <path d="M-37 -8Q-4 -26 32 -9Q13 29 -17 16Q-28 10 -37 -8Z" fill="url(#brass)" stroke="var(--gold-hover)" strokeWidth="2"/>
        <ellipse cx="2" cy="0" rx="8" ry="17"/><circle cx="7" cy="-6" r="4" fill="var(--text)"/>
      </g>
      <g id="paw" stroke="var(--gold)" strokeWidth="2">
        <path d="M-42 1Q-37 -35 -2 -32Q35 -34 43 1Q45 19 24 18H-22Q-45 19 -42 1Z" fill="var(--text)"/>
        <path d="M-17 16Q-21 6 -15 0M11 17Q8 6 14 1" fill="none" stroke="var(--bg2)"/>
      </g>
    </defs>
    <circle cx="300" cy="233" r="280" fill="url(#light)"/>
    <g fill="none" stroke="var(--gold)" opacity=".55">
      {[222,213,190].map(r=><path key={r} d={`M${300-r} 457V258a${r} ${r} 0 0 1 ${r*2} 0V457`}/>)}
      {Array.from({length:25},(_,i)=><path key={i} transform={`rotate(${i*7.5-90} 300 258)`} d="M300 70V48M300 76V150" opacity=".5"/>)}
      {[0,1,2].map(i=><path key={i} transform={`translate(0 ${i*8})`} d="M25 302H555M25 401H555"/>)}
    </g>
    <use href="#lamp" x="79"/><use href="#lamp" x="521"/>
    <g stroke="var(--gold)" strokeWidth="2">
      <path d="M150 451L167 367Q173 346 243 322H357Q427 346 433 367L450 451Z" fill="url(#fur)"/>
      <path d="M238 324L300 452L362 324" fill="var(--text)"/>
      <path d="M231 320L197 361L226 370L208 382L287 452ZM369 320L403 361L374 370L392 382L313 452Z" fill="var(--bg2)"/>
      <path d="M370 410L409 403L399 389L385 399L379 396Z" fill="var(--text)"/>
      <circle cx="300" cy="395" r="4"/><circle cx="300" cy="416" r="4"/>
    </g>
    <g className="host-head">
      <path d="M190 222Q165 165 178 100Q220 108 259 150Q300 140 341 150Q380 109 422 100Q435 163 410 222L421 251L412 248L421 267L407 264Q384 325 300 335Q216 325 193 264L179 267L188 248L179 251Z" fill="url(#fur)" stroke="var(--gold-hover)" strokeWidth="3"/>
      {[false,true].map(f=><g key={String(f)} transform={f?'translate(600) scale(-1 1)':undefined}>
        <path d="M195 192Q182 153 187 116Q213 125 235 154L219 152L222 163Z" fill="var(--gold)" opacity=".65"/>
        <path d="M216 191Q247 171 273 194M221 181L239 174" stroke="var(--gold)" fill="none" strokeWidth="2"/>
        <g transform="translate(250 224)"><g className="host-eye"><use href="#eye"/></g></g>
        <path d="M293 248Q271 268 231 266Q243 309 299 322L301 250Z" fill="var(--text)"/>
        <path d="M245 269Q188 252 136 263M249 275Q178 269 126 291M249 282Q183 287 154 311" stroke="var(--text)" strokeWidth="2" fill="none"/>
        <path d="M300 270V280Q287 294 271 281" stroke="var(--bg)" fill="none" strokeWidth="3"/>
        <circle cx="266" cy="274" r="2"/><circle cx="258" cy="279" r="1.5"/>
      </g>)}
      <path d="M285 259Q300 253 315 259Q310 270 300 273Q290 270 285 259Z" fill="var(--gold)" stroke="var(--bg3)" strokeWidth="2"/>
      <path d="M300 340Q272 320 250 322Q242 342 251 364Q272 366 300 349Q328 366 349 364Q358 342 350 322Q328 320 300 340Z" fill="var(--bg2)" stroke="var(--gold)" strokeWidth="2"/>
      <rect x="289" y="331" width="22" height="25" rx="6" fill="url(#brass)"/>
    </g>
    <path d="M17 451L100 421H500L583 451V476H17Z" fill="var(--bg2)" stroke="var(--gold)"/>
    <path d="M17 452H583M17 462H583M44 483H556M120 493H480" stroke="var(--gold)" strokeWidth="2"/>
    <use href="#paw" x="201" y="431"/><use href="#paw" x="392" y="431"/>
    <g className={done?'bell-ring':''} fill="url(#brass)" stroke="var(--bg3)" strokeWidth="2">
      <path d="M476 433Q477 400 507 398V390H520V398Q548 401 550 433Z"/><rect x="469" y="432" width="87" height="9" rx="4"/><rect x="502" y="385" width="23" height="7" rx="3"/>
    </g>
    <path d="M300 483l12 12-12 12-12-12Z" fill="var(--gold-hover)"/>
  </svg>
}
