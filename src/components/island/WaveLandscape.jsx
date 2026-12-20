import { useId } from 'react'

// Sky, horizon, distant hills, sea and foreground for each destination.
const colors = {
  genesis: ['#6c8dea', '#ffe8ac', '#688da6', '#3399a8', '#145f58'],
  tropical: ['#368dea', '#afffee', '#3ca4ac', '#12ccc8', '#075c55'],
  frozen: ['#18275f', '#88ffec', '#577dc0', '#3969a5', '#22386b'],
  volcanic: ['#542c68', '#ffb24c', '#984449', '#b74739', '#331e42'],
  sky: ['#7753c8', '#ffc0ba', '#ab88d8', '#ffe9d9', '#483983'],
  underwater: ['#29dfe4', '#1963bc', '#105499', '#104988', '#092758'],
}

function Palm({ transform }) {
  return (
    <g transform={transform}>
      <path d="M-6 0 Q10 -35 0 -70 Q18 -39 3 0Z" fill="#795041" />
      {[-1, 1].map((side) => (
        <g key={side} transform={`translate(0 -68) scale(${side} 1)`}>
          <path fill="#096951" d="M0 0 Q28 -16 39 15 Q24 4 18 5 L13 1 L14 6 Q8 2 0 0 M0 0 Q24 4 16 28 Q9 12 0 0" />
          <path fill="#60b83f" d="M0 0 Q5 -33 32 -21 L21 -16 L15 -16 L16 -13 Z" />
        </g>
      ))}
    </g>
  )
}

export default function WaveLandscape({ id }) {
  const gradient = useId()
  const [sky, horizon, far, sea, near] = colors[id]
  return (
    <svg viewBox="0 0 480 148" width="100%" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x2="0" y2="1">
          <stop stopColor={sky} />
          <stop offset="0.74" stopColor={horizon} />
        </linearGradient>
      </defs>
      <path fill={`url(#${gradient})`} d="M0 0H480V148H0Z" />
      {id !== 'underwater' && (
        <>
          <circle cx="331" cy="50" r="44" fill="#fff" opacity=".14" />
          <circle cx="331" cy="50" r="28" fill="#fff4c4" />
          <path fill="#fff" opacity=".62" d="M20 31q9-9 24-6q15-24 35-2q14-2 19 8zM368 52q13-9 26-7q13-19 27-1q19-3 25 8z" />
        </>
      )}
      <path fill={far} d="M0 61L67 87 116 69 189 110 267 78 324 99 405 60 480 78V132H0Z" />
      <path fill={sea} d="M0 105H480V148H0Z" />
      <path stroke={horizon} strokeWidth="3" strokeLinecap="round" opacity=".68" d="M266 112h94m-73 7h44m-27 8h55m-132 9h70m91-25h53M36 116h88m-66 10h34" />
      {(id === 'tropical' || id === 'genesis') && (
        <>
          <ellipse cx="153" cy="123" rx="125" ry="12" fill="#b9fff0" />
          <path d="M40 123Q147 73 265 123Q150 134 40 123" fill="#ffd384" />
          <path d="M76 111Q93 100 117 101Q149 73 174 99Q213 90 225 112Z" fill="#83c239" />
          <Palm transform="translate(112 106) rotate(-17) scale(.83)" />
          {id === 'genesis' ? (
            <g transform="translate(166 98)">
              <path d="M-14 0L-8-64H8L14 0Z" fill="#fff5da" />
              <path d="M-11-34H11L12-18H-12ZM-15-62H15V-68L0-80L-15-68Z" fill="#d74e44" />
              <path d="M-5-59H5V-49H-5Z" fill="#253368" />
            </g>
          ) : <Palm transform="translate(174 101) rotate(14)" />}
          <path fill={near} d="M480 65Q427 60 432 101Q387 94 392 122L336 148H480Z" />
          <Palm transform="translate(451 120) rotate(-26) scale(1.25)" />
          <path d="M236 43q7-4 12 2q6-8 12-6m-2 20q4-3 8 1q4-6 9-5" fill="none" stroke={near} strokeWidth="2.5" />
        </>
      )}
      {id === 'frozen' && (
        <>
          <path d="M-10 45Q108-10 183 32T399-15" stroke="#74ffd4" strokeWidth="18" opacity=".45" fill="none" />
          <path fill={near} d="M0 99L90 32 118 63 160 14 255 111H0ZM353 110L433 35 480 82V113Z" />
          <path fill="#dcffff" d="M58 56L90 32 118 63 87 47 81 59 75 51ZM100 84L160 14 220 75 178 50 172 64 153 43ZM394 72L433 35 472 74 432 54Z" />
          <path fill="#a5eaff" d="M0 119L126 126 80 148H0ZM345 142L395 122 480 119V148Z" />
        </>
      )}
      {id === 'volcanic' && (
        <>
          <path fill={near} d="M0 120L97 73 132 34 182 34 232 84 295 116ZM368 148L443 87 480 112V148Z" />
          <path fill="#ff7533" d="M132 34H182L218 83 178 52 174 82 160 49 146 65 124 105 130 72 110 75Z" />
          <path fill="#ffdd58" d="M132 34H182L164 42 150 56Z" />
          {[0, 1, 2, 3, 4, 5, 6].map(i => <circle key={i} cx={110 + i * 15} cy={8 + (i * 13) % 21} r="2.5" fill="#ffe573" />)}
        </>
      )}
      {id === 'sky' && (
        <>
          {['translate(163 47)', 'translate(362 90) scale(.62)', 'translate(32 76) scale(.38)'].map(transform => (
            <g key={transform} transform={transform}>
              <path fill={near} d="M-77 0H77L49 39 25 42 8 75-31 50-52 43Z" />
              <ellipse rx="77" ry="12" fill="#a8e06a" />
              <path fill="#aef9ff" d="M19 3H44L39 66 33 51 26 97Z" />
              <path fill="#337661" d="M-52 1L-41-30-30 1ZM-31 3L-16-41-1 3Z" />
            </g>
          ))}
          <path fill="#fff7ee" d="M0 131Q54 86 91 129Q124 113 172 145Q209 100 255 125Q317 87 372 122Q411 84 480 109V148H0Z" />
        </>
      )}
      {id === 'underwater' && (
        <>
          <path fill="#beffff" opacity=".23" d="M124 0H185L28 148H0ZM219 0H246L154 148H88ZM276 0H337L300 148H215Z" />
          <path fill={near} d="M0 90L61 131 166 119V74L179 51 192 74V92H212V51L233 17 254 51V91H277V66L293 44 309 66V114L407 131 480 87V148H0Z" />
          <path fill="#59f6ec" d="M226 61h14v22h-14ZM174 81h9v12h-9ZM288 76h9v12h-9Z" />
          <path fill="none" stroke="#ff819a" strokeLinecap="round" strokeWidth="9" d="M83 146V82M83 118L61 101V88M83 107L105 94V73M411 145V86M411 106L388 91M411 121L432 102V78" />
          {[0, 1, 2, 3].map(i => <path key={i} transform={`translate(${325 + i * 26} ${24 + (i * 17) % 35})`} fill="#ffdb72" d="M0 0Q7-9 17-2L23-6V6L17 2Q7 9 0 0" />)}
        </>
      )}
    </svg>
  )
}
