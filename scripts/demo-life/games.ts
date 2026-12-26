import type { Economy } from '../../src/lib/types'

// The games of the demo library. npm run demo:games launches them in an empty database, and what
// happened to them afterwards is in stories.ts. Together they have every kind of game there is.

export interface DemoGame {
  slug: string
  name: string
  symbol: string
  description: string
  /** What the creator typed. The template follows from these words, like for everybody. */
  prompt: string
  /** The whole picture, 512 by 512. */
  logo: string
  /** What the creator changed in the suggested shop, tiers and rules. */
  economy?: Partial<Economy>
}

export const GAMES: DemoGame[] = [
  {
    slug: 'frost-oath', name: 'Frost Oath', symbol: 'FROST',
    description: 'One axe, one oath and a hall full of ice. Every court you clear brings the winter a step closer.',
    prompt: 'A viking with an axe fights bosses in a frozen hall, hack and slash. He swears an oath at the gate, parries heavy blows and calls the axe back into his hand.',
    // An axe in the snow.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#16324a"/>
      <path d="M0 392 128 330 250 380 372 318 512 384V512H0Z" fill="#dcecf5"/>
      <path d="M236 96H276V436H236Z" fill="#8a5a34"/><path d="M236 214H276V236H236ZM236 262H276V284H236Z" fill="#5e3a1f"/>
      <path d="M276 108C346 84 410 116 424 196 386 190 330 206 276 236Z" fill="#cfe3ee"/><path d="M424 196C386 190 330 206 276 236V206C326 172 378 164 420 172Z" fill="#8fb4c8"/>
      <path d="M236 120 176 148 176 196 236 220Z" fill="#a9c7d6"/>
    </svg>`,
  },
  {
    slug: 'moss-market', name: 'Moss Market', symbol: 'MOSS',
    description: 'Fight moss creatures through an old temple, then see what the traders have today.',
    prompt: 'Third person sword fights against moss creatures in an old temple, with a market in front. Parry, throw the axe and beat the golem that guards the last court.',
    // Two cards from the market.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#2f5d50"/>
      <g transform="rotate(-14 200 240)"><rect x="140" y="110" width="170" height="250" rx="26" fill="#f5f0e2"/></g>
      <g transform="rotate(8 300 260)"><rect x="210" y="126" width="180" height="260" rx="26" fill="#ffce4a"/><circle cx="300" cy="256" r="44" fill="#2f5d50"/><path d="M300 212C318 236 318 276 300 300 282 276 282 236 300 212Z" fill="#7fc08a"/></g>
    </svg>`,
  },
  {
    slug: 'hollow-quarter', name: 'Hollow Quarter', symbol: 'HOLLOW',
    description: 'A street, a yard and a house, taken room by room. Then hold them until the pickup comes.',
    prompt: 'A realistic military shooter. A small squad takes a ruined town street by street, clears a house room by room, holds it against a counter attack with an armoured gunner and gets out at night.',
    // Two empty windows, one of them lit.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#d9a55c"/>
      <circle cx="372" cy="150" r="58" fill="#f6dfae"/>
      <path d="M0 330 92 262V330H150V214L214 178V330H512V512H0Z" fill="#a9743d"/>
      <path d="M96 512V196L150 168 176 118 236 142 262 96 322 128 344 180 416 208V512Z" fill="#2c2a27"/>
      <path d="M96 196 150 168 176 118 236 142 262 96 322 128 344 180 416 208V232L340 206 318 158 266 130 240 172 184 150 158 194 96 222Z" fill="#453f37"/>
      <path d="M150 262H214V356H150Z" fill="#12110f"/><path d="M290 262H354V356H290Z" fill="#ffcf70"/><path d="M322 262V356M290 309H354" stroke="#2c2a27" stroke-width="9"/>
      <path d="M214 512V408H292V512Z" fill="#12110f"/>
      <path d="M40 512 108 452 196 482 300 450 402 486 470 456 512 480V512Z" fill="#6f5434"/>
    </svg>`,
  },
  {
    slug: 'drift-harbour', name: 'Drift Harbour', symbol: 'DRIFT',
    description: 'Three laps between containers and cranes. The wet corner by the ferry decides most races.',
    prompt: 'Kart racing with drift and boost around a harbour. Take the wet corners sideways, pick up gadgets and beat your own ghost.',
    // A corner taken sideways.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#0f5a57"/>
      <path d="M-20 420C120 420 150 250 300 236 400 226 430 160 420 60" fill="none" stroke="#123" stroke-width="132" stroke-opacity="0.55"/>
      <path d="M-20 420C120 420 150 250 300 236 400 226 430 160 420 60" fill="none" stroke="#f4f7e8" stroke-width="10" stroke-dasharray="44 32"/>
      <g transform="rotate(-34 262 262)"><rect x="176" y="214" width="172" height="96" rx="34" fill="#ff7a3d"/><rect x="232" y="228" width="66" height="68" rx="18" fill="#ffd9a8"/><path d="M190 200H234V218H190ZM290 200H334V218H290ZM190 306H234V324H190ZM290 306H334V324H290Z" fill="#101a1a"/></g>
    </svg>`,
  },
  {
    slug: 'cloud-hopper', name: 'Cloud Hopper', symbol: 'CLOUD',
    description: 'Small islands, long falls and one more jump than you think you have.',
    prompt: 'A platformer where you jump between floating islands, bounce on flowers and collect gems on the way to the highest camp.',
    // An island in the sky.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#7a8ff0"/>
      <circle cx="386" cy="124" r="50" fill="#fff2c2"/>
      <path d="M110 262H402C392 336 330 402 262 440 196 402 128 340 110 262Z" fill="#8a5b43"/><path d="M96 226H416C424 226 426 262 402 272 340 292 170 292 110 272 88 262 88 226 96 226Z" fill="#6fd07c"/>
      <path d="M250 226V150" stroke="#5a3a28" stroke-width="16" stroke-linecap="round"/><circle cx="250" cy="132" r="48" fill="#3fa85c"/>
      <path d="M40 366C40 338 84 334 94 356 118 344 142 366 128 388H48C36 388 34 372 40 366Z" fill="#fff" fill-opacity="0.85"/>
    </svg>`,
  },
  {
    slug: 'moth-lantern', name: 'Moth Lantern', symbol: 'MOTHL',
    description: 'You are the moth. The light is a long way up.',
    prompt: 'A moth hops from lantern to lantern up a tall tower, a quick jumping game. Never fall, and never stay on one lantern for long.',
    // A moth in front of its light.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#241a3d"/>
      <circle cx="256" cy="230" r="170" fill="#3b2a63"/><circle cx="256" cy="230" r="112" fill="#ffd982"/>
      <path d="M250 250C190 150 92 160 84 236 78 300 170 340 250 290Z" fill="#b69be8"/><path d="M262 250C322 150 420 160 428 236 434 300 342 340 262 290Z" fill="#9a7dd6"/>
      <path d="M250 288C214 306 176 352 206 392 232 412 254 356 256 316 258 356 280 412 306 392 336 352 298 306 262 288Z" fill="#8468c2"/>
      <rect x="243" y="196" width="26" height="152" rx="13" fill="#fff4dc"/><path d="M250 200C238 162 216 150 200 152M262 200C274 162 296 150 312 152" fill="none" stroke="#fff4dc" stroke-width="8" stroke-linecap="round"/>
    </svg>`,
  },
  {
    slug: 'tin-comet', name: 'Tin Comet', symbol: 'TINCO',
    description: 'A tin comet with a dent, hopping home between clouds.',
    prompt: 'A quick jumping game where a small tin comet hops between clouds and picks up coins before the storm catches it.',
    // The comet and its tail.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#12344f"/>
      <path d="M40 472 290 170 352 232Z" fill="#ff9a4d"/><path d="M92 472 300 200 334 236Z" fill="#ffe08f"/>
      <circle cx="336" cy="182" r="104" fill="#b9c8d3"/><path d="M336 78A104 104 0 0 1 336 286 150 150 0 0 0 336 78Z" fill="#8ea3b2"/>
      <circle cx="300" cy="150" r="17" fill="#6d8495"/><circle cx="352" cy="226" r="12" fill="#6d8495"/><circle cx="318" cy="206" r="8" fill="#6d8495"/>
      <circle cx="84" cy="96" r="7" fill="#fff"/><circle cx="180" cy="60" r="5" fill="#fff"/><circle cx="446" cy="396" r="7" fill="#fff"/>
    </svg>`,
  },
  {
    slug: 'paper-harbour', name: 'Paper Harbour', symbol: 'PAPH',
    description: 'Fold a boat, then jump from one to the next before they get wet.',
    prompt: 'Jump across paper boats in a harbour, a platformer. Boats sink a little after you land, and the lighthouse is the last stop.',
    // A folded boat.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#e9805f"/>
      <path d="M0 356C64 330 128 382 192 356 256 330 320 382 384 356 448 330 512 356 512 356V512H0Z" fill="#23506b"/>
      <path d="M256 116 376 292H136Z" fill="#fff8ea"/><path d="M256 116 256 292H136Z" fill="#e4d8bf"/>
      <path d="M76 280H436L364 386H148Z" fill="#fffdf6"/><path d="M76 280 256 280 148 386Z" fill="#efe5d0"/>
    </svg>`,
  },
  {
    slug: 'carat-row', name: 'Carat Row', symbol: 'CARAT',
    description: 'The last workshop on the row still has its lamp on. Thirty orders have to be set before the customers wake up.',
    prompt: 'A match three puzzle at a jeweller\'s bench at night. Swap cut stones on a tray, make lines of four and five for special stones, split the rough ones and bring the brass keys down. Long chains pay the most.',
    // A cut stone under a lamp.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#12241d"/>
      <path d="M256 0 470 512H42Z" fill="#1d3a2e"/>
      <path d="M150 152H362L432 236 256 430 80 236Z" fill="#c92f42"/>
      <path d="M150 152 198 236H80Z" fill="#e4566a"/><path d="M150 152H256L198 236Z" fill="#f48b98"/><path d="M256 152 314 236H198Z" fill="#fbc6cb"/><path d="M256 152H362L314 236Z" fill="#f0717f"/><path d="M362 152 432 236H314Z" fill="#b32438"/>
      <path d="M80 236H198L256 430Z" fill="#b5263a"/><path d="M198 236H314L256 430Z" fill="#dd4256"/><path d="M314 236H432L256 430Z" fill="#8b182a"/>
      <path d="M404 78 414 112 448 122 414 132 404 166 394 132 360 122 394 112Z" fill="#fff0c8"/>
      <path d="M120 462H392" stroke="#d6a24a" stroke-width="16" stroke-linecap="round"/>
    </svg>`,
  },
  {
    slug: 'last-parcel', name: 'Last Parcel', symbol: 'PARCEL',
    description: 'The last parcel of the night goes over the rooftops. One mistake brings the watch drone close, the next one ends the run.',
    prompt: 'Endless runner over wet rooftops at night. A courier runs in three lanes, slides under pipes, dodges freight trains and runs along walls while a watch drone chases him.',
    // A parcel on the move.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#1b2a38"/>
      <path d="M44 214H146M26 270H128M58 326H138" stroke="#ffb45c" stroke-width="18" stroke-linecap="round"/>
      <g transform="rotate(-9 300 270)">
        <path d="M168 190 300 146 432 190 300 236Z" fill="#e2a458"/><path d="M168 190 300 236V402L168 352Z" fill="#b8763a"/><path d="M432 190 300 236V402L432 352Z" fill="#8f5526"/>
        <path d="M212 175 344 220V284L320 292V229L188 183Z" fill="#fbe6bf"/>
        <circle cx="386" cy="300" r="19" fill="#ff5a36"/>
      </g>
      <path d="M96 446H416" stroke="#2f4457" stroke-width="16" stroke-linecap="round"/>
    </svg>`,
  },
  {
    slug: 'deep-acre', name: 'Deep Acre', symbol: 'ACRE',
    description: 'One acre of blocks. Dig it up, build on it, and keep the fires burning when the sun goes down.',
    prompt: 'A block world where you mine ore, craft better tools and build a hut before the sun goes down. After sunset creatures come. Light four beacons and beat what they wake up.',
    // One of the old beacons, lit.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#1f4d54"/>
      <path d="M256 330 420 412 256 494 92 412Z" fill="#17393f"/>
      <path d="M256 214 372 272V404L256 462 140 404V272Z" fill="#5b6472"/><path d="M256 330 372 272V404L256 462Z" fill="#474e5b"/><path d="M256 214 372 272 256 330 140 272Z" fill="#8b94a3"/>
      <path d="M198 316 226 367 198 390 170 339Z" fill="#ffc861"/><path d="M314 316 342 339 314 390 286 367Z" fill="#e79f35"/>
      <path d="M256 44 316 134 298 226 256 268 214 226 196 134Z" fill="#ffb13d"/><path d="M256 126 286 180 256 240 226 180Z" fill="#fff0c2"/>
    </svg>`,
  },
  {
    slug: 'copper-cup', name: 'Copper Cup', symbol: 'COPPER',
    description: 'Two cars a side, one ball as big as a van and a hall full of people. Three wins and the cup is yours.',
    prompt: 'Football with rocket cars in a floodlit hall after the rain. Two against two, cars that boost, jump and fly at one huge ball. Win three short matches in a row to lift the copper cup.',
    // The cup with the ball in it.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#12262b"/>
      <path d="M0 360 512 300V512H0Z" fill="#1c3a40"/>
      <circle cx="256" cy="150" r="92" fill="#f1ece2"/><path d="M256 108 296 138 281 186H231L216 138Z" fill="#1a1c1e"/><path d="M170 118 196 82 214 96 186 140ZM342 118 316 82 298 96 326 140Z" fill="#1a1c1e"/>
      <path d="M140 196H372C372 296 330 344 276 352V400H330V436H182V400H236V352C182 344 140 296 140 196Z" fill="#c8743a"/><path d="M256 196H372C372 296 330 344 276 352V400H330V436H256Z" fill="#a1562a"/>
      <path d="M140 216C84 210 84 300 168 306M372 216C428 210 428 300 344 306" fill="none" stroke="#c8743a" stroke-width="20"/>
    </svg>`,
  },
  {
    slug: 'five-lamps', name: 'Five Lamps', symbol: 'LAMPS',
    description: 'Five a side on the small pitch behind the station. The lamps go on, the boards stay up, and three wins bring the cup home.',
    prompt: 'Five a side football on a small pitch under floodlights. Two halves of two minutes, boards instead of throw-ins, hard shots and a keeper who dives. Win three matches in a row to lift the cup.',
    // Five lamps over the pitch, and the ball under them.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#0f2f33"/>
      <path d="M68 128 0 512H512L444 128Z" fill="#17474a"/><path d="M0 366H512V512H0Z" fill="#2f7a45"/><path d="M0 366H512V384H0Z" fill="#e9e4d4"/>
      <path d="M52 92H460V112H52Z" fill="#0a1f22"/>
      <path d="M62 70H134V134H62ZM141 70H213V134H141ZM220 70H292V134H220ZM299 70H371V134H299ZM378 70H450V134H378Z" fill="#ffd27a"/><path d="M78 84H118V120H78ZM157 84H197V120H157ZM236 84H276V120H236ZM315 84H355V120H315ZM394 84H434V120H394Z" fill="#fff6dc"/>
      <circle cx="256" cy="330" r="112" fill="#f4efe4"/><path d="M256 278 305 314 286 372H226L207 314Z" fill="#17191b"/>
      <path d="M256 218V278M362 296 305 314M322 420 286 372M190 420 226 372M150 296 207 314" stroke="#17191b" stroke-width="12"/>
    </svg>`,
  },
  {
    slug: 'iron-toll', name: 'Iron Toll', symbol: 'TOLL',
    description: 'One road, one gate and a lot of uninvited guests. Build towers along the way and make every one of them pay.',
    prompt: 'Tower defence in a mountain valley. Old armoured dead march down the road to our gate in waves. Build and upgrade towers along the road, drop rocks on them and blow the horn.',
    // The gate at the end of the road.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#3d5240"/>
      <path d="M0 330 118 214 206 300 330 176 512 340V512H0Z" fill="#2d3f31"/>
      <path d="M206 512 236 372H276L330 512Z" fill="#cfae74"/>
      <path d="M126 152H166V182H196V152H236V182H276V152H316V182H346V152H386V404H126Z" fill="#b7b0a2"/><path d="M256 182H276V152H316V182H346V152H386V404H256Z" fill="#9b9486"/>
      <path d="M196 404V312A60 60 0 0 1 316 312V404Z" fill="#1c241c"/>
      <path d="M226 262V404M256 252V404M286 262V404M196 322H316M196 362H316" stroke="#e0a53a" stroke-width="11"/>
      <path d="M256 152V50" stroke="#6b4a2c" stroke-width="12" stroke-linecap="round"/><path d="M262 54H356L332 84 356 114H262Z" fill="#c4502f"/>
    </svg>`,
  },
  {
    slug: 'tallow-house', name: 'Tallow House', symbol: 'TALLOW',
    description: 'Six people sit down at your table, one after the other. Cards cost candles, and nobody leaves before morning.',
    prompt: 'A card duel in an old inn by lamplight. Build a deck of animals and spells, pay for cards with candles and beat six strangers, one after the other. A new card after every win.',
    // A card whose picture is a candle.
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="#3a1a16"/>
      <rect x="128" y="86" width="236" height="332" rx="22" fill="#7a2f22" transform="rotate(-13 246 252)"/>
      <g transform="rotate(7 270 262)">
        <rect x="146" y="88" width="244" height="346" rx="22" fill="#ead9b4"/><rect x="166" y="108" width="204" height="306" rx="12" fill="none" stroke="#8a5a2c" stroke-width="7"/>
        <path d="M236 268H300V376H236Z" fill="#fff6dd"/><path d="M268 268H300V376H268Z" fill="#dcc592"/><path d="M212 376H324V394H212Z" fill="#8a5a2c"/>
        <path d="M268 138 304 200 296 236 268 260 240 236 232 200Z" fill="#e8872b"/><path d="M268 190 284 220 268 252 252 220Z" fill="#fff0c2"/>
      </g>
    </svg>`,
  },
]
