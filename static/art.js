// All artwork, drawn by hand in SVG for this app.
let nextId = 0;
const uid = () => `art${(nextId += 1)}`;

function svg(viewBox, body, className = "") {
  const box = document.createElement("div");
  box.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" class="${className}" aria-hidden="true" focusable="false">${body}</svg>`;
  return box.firstElementChild;
}

/* ---------- small icons ---------- */

const ICONS = {
  flake: '<path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9.5 3.5 12 6l2.500-2.500M9.500 20.500 12 18l2.500 2.500M4 10.600l3.400-.9-.9-3.400M20 13.400l-3.400.9.9 3.400M4 13.400l3.400.9-.9 3.400M20 10.600l-3.400-.9.9-3.400"/>',
  jar: '<path d="M7 3h10v3H7zM6.500 6C5 7.500 4.500 9 4.500 11v7a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-7c0-2-.5-3.500-2-5M5 13h14"/>',
  mask: '<path d="M12 3c5 0 8 3 8 8 0 6-4 10-8 10s-8-4-8-10c0-5 3-8 8-8zM8 11h2M14 11h2M9 16c2 1.300 4 1.300 6 0"/>',
  mic: '<path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.500 6.500 0 0 0 13 0M12 17.500V21M8.500 21h7"/>',
  play: '<path d="M8 5v14l11-7z"/>',
  stop: '<path d="M7 7h10v10H7z"/>',
  photo: '<path d="M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 4M15.500 9.500h.01"/>',
  person: '<path d="M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4.500 20c1-4 4-5.500 7.500-5.500s6.500 1.500 7.500 5.500"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};
export const icon = (name) => svg("0 0 24 24", `<g fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</g>`, "icon");

/* ---------- ice block ---------- */

function blockPath(m) {
  const top = 24 + 76 * m;
  const left = 20 - 4 * m;
  const right = 160 - left;
  const lean = 3 + 13 * m;
  const r = 12 + 14 * m;
  const sag = 11 * m;
  return `M${left} 146 L${left + lean} ${top + r} Q${left + lean + 1} ${top} ${left + lean + r} ${top + sag * 0.4}`
    + ` Q80 ${top - 2 + sag * 1.6} ${right - lean - r} ${top} Q${right - lean - 1} ${top} ${right - lean} ${top + r + sag * 0.5}`
    + ` L${right} 146 Q${right} 151 ${right - 6} 151 L${left + 6} 151 Q${left} 151 ${left} 146Z`;
}

const crystal = (x, y, s, turn) =>
  `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${s})"><path d="M0-8V8M-7-4 7 4M7-4-7 4M-2.500-6 0-3.500 2.500-6M-2.500 6 0 3.500 2.500 6"/></g>`;
const CRYSTALS = [[36, 44, 1, 10], [126, 128, 1.1, 25], [122, 42, 0.8, 0], [36, 126, 0.8, 40], [80, 36, 0.7, 15], [30, 86, 0.7, 5], [131, 86, 0.8, 30]];

/** An ice block around an item. Call .setMelt(0..1) on the result to melt it. */
export function iceBlock({ thumb, layers = 1 }) {
  const id = uid();
  const shells = Math.min(layers, 5) - 1;
  const el = svg("0 0 160 170", `
    <defs>
      <linearGradient id="${id}g" x1="0" y1="0" x2=".7" y2="1">
        <stop offset="0" stop-color="#f2fdff" stop-opacity=".88"/><stop offset=".45" stop-color="#9fe6ff" stop-opacity=".5"/><stop offset="1" stop-color="#4fb4e6" stop-opacity=".66"/>
      </linearGradient>
      <clipPath id="${id}c"><path data-block/></clipPath>
      <clipPath id="${id}t"><rect x="46" y="66" width="68" height="68" rx="9"/></clipPath>
    </defs>
    <ellipse data-puddle cx="80" cy="152" fill="#7fd6f7"/>
    ${Array.from({ length: shells }, (_, i) => `<path data-block fill="none" stroke="#c9f3ff" stroke-linejoin="round" stroke-width="${(shells - i) * 7}" stroke-opacity=".28"/>`).join("")}
    <g data-item>
      ${thumb
    ? `<image x="46" y="66" width="68" height="68" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id}t)"/><rect x="46" y="66" width="68" height="68" rx="9" fill="none" stroke="#fff" stroke-width="2.500"/>`
    : '<path d="M52 88h56v42a6 6 0 0 1-6 6H58a6 6 0 0 1-6-6z" fill="#7d6fd6"/><path d="M48 78h64v13H48z" fill="#9a8df0"/><path d="M75 78h10v58H75z" fill="#e2defc"/><path d="M80 78c-7-14-22-13-19-4 2 4 12 4 19 4zM80 78c7-14 22-13 19-4-2 4-12 4-19 4z" fill="none" stroke="#e2defc" stroke-width="4"/>'}
    </g>
    <g clip-path="url(#${id}c)">
      <rect width="160" height="170" fill="url(#${id}g)"/>
      <g data-frost>
        <path d="M0 20h160v18l-9 5-8-3-10 9-12-7-9 4-12-8-11 6-13-5-12 9-10-5-13 8-11-7-12 9-9-4-9 6z" fill="#fff" opacity=".6"/>
        <path d="M0 160h160v-22l-12-6-9 7-11-8-12 9-14-5-12 6-15-7-13 7-12-5-14 6-11-8-13 7-12-5z" fill="#fff" opacity=".38"/>
        <g fill="none" stroke="#fff" stroke-width="1.300" stroke-linecap="round">${CRYSTALS.slice(0, 2 + layers).map((c) => crystal(...c)).join("")}</g>
      </g>
      <path d="M40 20 26 151M52 20 42 100" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".38"/>
      <path d="M126 20 142 151" stroke="#fff" stroke-width="2" opacity=".35"/>
      <path data-cracks class="cracks" pathLength="1" d="M84 20 74 50 90 70 70 96 88 118 78 151M74 50 48 62 30 58M90 70 118 78 142 66M70 96 44 108 22 104M88 118 112 122 136 140" fill="none" stroke="#fff" stroke-width="2.200" stroke-linejoin="round"/>
    </g>
    <path data-block fill="none" stroke="#e6faff" stroke-width="2" stroke-opacity=".85"/>
    <g data-drips fill="#bdeeff"><path class="drip" d="M34 112q5 8 0 10-5-2 0-10z"/><path class="drip" d="M80 104q5 8 0 10-5-2 0-10z"/><path class="drip" d="M126 112q5 8 0 10-5-2 0-10z"/></g>`, "ice");
  if (thumb) el.querySelector("image").setAttribute("href", thumb);

  const blocks = el.querySelectorAll("[data-block]");
  const puddle = el.querySelector("[data-puddle]");
  const frost = el.querySelector("[data-frost]");
  const drips = el.querySelector("[data-drips]");
  el.setMelt = (m) => {
    const d = blockPath(m);
    blocks.forEach((b) => b.setAttribute("d", d));
    puddle.setAttribute("rx", 56 + 22 * m);
    puddle.setAttribute("ry", 3 + 8 * m);
    puddle.setAttribute("opacity", 0.2 + 0.4 * m);
    frost.setAttribute("opacity", 1 - 0.85 * m);
    drips.setAttribute("opacity", m > 0.02 ? 0.35 + 0.6 * m : 0);
  };
  el.setMelt(0);
  return el;
}

/** Triangles that tile the melted block, for the shatter. Each has its own centre. */
export function iceShards() {
  const points = [[18, 98], [48, 92], [80, 100], [112, 92], [142, 98], [30, 122], [62, 118], [98, 120], [130, 120], [16, 151], [50, 151], [84, 151], [116, 151], [144, 151]];
  const tris = [[0, 1, 5], [1, 6, 5], [1, 2, 6], [2, 7, 6], [2, 3, 7], [3, 8, 7], [3, 4, 8], [0, 5, 9], [5, 10, 9], [5, 6, 10], [6, 11, 10], [6, 7, 11], [7, 12, 11], [7, 8, 12], [8, 13, 12], [4, 13, 8]];
  const el = svg("0 0 160 170", tris.map((t, i) => {
    const p = t.map((n) => points[n]);
    return `<polygon points="${p.join(" ")}" fill="${["#e9fbff", "#a5e7ff", "#6cc8f0"][i % 3]}" fill-opacity=".85" stroke="#fff" stroke-width=".8"/>`;
  }).join(""), "ice");
  el.shards = [...el.querySelectorAll("polygon")].map((node, i) => {
    const p = tris[i].map((n) => points[n]);
    return { node, x: (p[0][0] + p[1][0] + p[2][0]) / 3 - 80, y: (p[0][1] + p[1][1] + p[2][1]) / 3 - 130 };
  });
  return el;
}

/* ---------- jar and coins: the only gold in the app ---------- */

const coinBody = (x, y, r = 11) =>
  `<g transform="translate(${x} ${y})"><circle r="${r}" fill="#ffc94d" stroke="#b97a10" stroke-width="1.500"/><circle r="${r * 0.7}" fill="none" stroke="#fff0bf" stroke-width="1.200"/><path d="M${-r * 0.3}-${r * 0.35}h${r * 0.6}M${-r * 0.3}-${r * 0.05}h${r * 0.6}M${-r * 0.2}-${r * 0.35}c${r * 0.6} 0 ${r * 0.6} ${r * 0.6} 0 ${r * 0.6}l${r * 0.4} ${r * 0.4}" fill="none" stroke="#8a5806" stroke-width="1.300" stroke-linecap="round"/></g>`;
export const coin = () => svg("-13 -13 26 26", coinBody(0, 0), "coin");

/** The Frost Jar. Call .setLevel(0..1) on the result to fill it. */
export function jar() {
  const id = uid();
  const inside = "M46 44h88c14 12 22 24 22 44v84c0 14-8 22-22 22H46c-14 0-22-8-22-22V88c0-20 8-32 22-44z";
  let coins = "";
  for (let row = 0; row < 11; row += 1) {
    for (let col = 0; col < 9; col += 1) coins += coinBody(18 + col * 18 + (row % 2) * 9, 60 + row * 14 + ((col * 7) % 5), 11);
  }
  const el = svg("0 0 180 206", `
    <defs><clipPath id="${id}"><path d="${inside}"/></clipPath></defs>
    <path d="${inside}" fill="#9fe6ff" fill-opacity=".1"/>
    <g clip-path="url(#${id})"><g data-fill class="jar-fill"><rect x="10" y="56" width="160" height="170" fill="#d9992a"/>${coins}</g></g>
    <path d="${inside}" fill="none" stroke="#c9f3ff" stroke-width="3"/>
    <path d="M40 84c-4 12-5 40-3 66" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".45"/>
    <rect x="40" y="30" width="100" height="14" rx="6" fill="#9fdcf2" stroke="#e6faff" stroke-width="2"/>`, "jar");
  const fill = el.querySelector("[data-fill]");
  // A let-go item always shows at least a few coins.
  el.setLevel = (p) => { fill.style.transform = `translateY(${p <= 0 ? 160 : (1 - Math.max(0.1, p)) * 146}px)`; };
  el.setLevel(0);
  return el;
}

/* ---------- the four characters ---------- */

const CHARACTERS = {
  // A little alarm creature: its mouth is a loudhailer and its hat is a warning light.
  siren: `
    <g fill="none" stroke="#ff9d9d" stroke-width="3" stroke-linecap="round"><path class="wave" d="M104 60c6 6 6 18 0 24"/><path class="wave" d="M110 52c10 11 10 29 0 40"/></g>
    <path d="M42 100v9M62 100v9" stroke="#b63c55" stroke-width="6" stroke-linecap="round"/>
    <path d="M22 72c0-24 12-38 31-38s30 14 30 38c0 20-12 30-30 30S22 92 22 72z" fill="#f2647c"/>
    <path d="M40 36c0-18 26-18 26 0z" fill="#ffb3bd"/><path d="M34 34h38v7H34z" rx="3" fill="#b63c55"/>
    <path d="M53 12v-6M34 18l-5-5M72 18l5-5" stroke="#ffb3bd" stroke-width="3" stroke-linecap="round"/>
    <path d="M58 68 98 54v36L58 78z" fill="#ffd9de"/><ellipse cx="98" cy="72" rx="6" ry="18" fill="#8d2a40"/>
    <circle cx="40" cy="60" r="7" fill="#fff"/><circle cx="58" cy="56" r="7" fill="#fff"/><circle cx="42" cy="60" r="3.200" fill="#2a1030"/><circle cx="60" cy="56" r="3.200" fill="#2a1030"/>
    <path d="M32 50l10-2M50 46l12-1" stroke="#8d2a40" stroke-width="3" stroke-linecap="round"/>`,
  // The same long-eared shape, three times, each fainter than the last.
  echo: `
    ${[[26, 0.22], [13, 0.45], [0, 1]].map(([x, o]) => `<g transform="translate(${x} 0)" opacity="${o}" class="${x ? "ripple" : ""}">
      <path d="M24 104c-6-30-2-50 6-58-8-14-8-32 0-34 8-1 12 14 13 28h8c1-14 6-29 14-27 8 2 6 20-2 33 9 8 13 28 7 58-3 5-8 0-12 0s-6 5-11 5-7-5-11-5-9 5-12 0z" fill="#a78bfa"/></g>`).join("")}
    <circle cx="39" cy="60" r="6.500" fill="#fff"/><circle cx="56" cy="60" r="6.500" fill="#fff"/><circle cx="41" cy="61" r="3" fill="#231a4d"/><circle cx="58" cy="61" r="3" fill="#231a4d"/>
    <ellipse cx="48" cy="77" rx="6" ry="7" fill="#4b3796"/><path d="M33 22c-1 8 0 14 2 18M62 23c1 7-1 13-3 17" stroke="#d9ccff" stroke-width="4" stroke-linecap="round" fill="none"/>`,
  // A sleepy bank of mist with heavy eyelids.
  fog: `
    <path d="M22 88c-14-2-16-22-1-26-2-18 18-26 28-15 8-16 34-12 35 7 16-2 24 14 15 25-4 7-10 9-16 9z" fill="#a9b9d6"/>
    <path d="M30 88c-8-1-12-8-9-15 14 8 54 9 78-3 2 10-5 18-14 18z" fill="#8a9cbe"/>
    <g fill="none" stroke="#c5d2e8" stroke-width="5" stroke-linecap="round"><path class="wisp" d="M24 98h46"/><path class="wisp" d="M46 108h44"/></g>
    <circle cx="46" cy="66" r="7.500" fill="#fff"/><circle cx="70" cy="66" r="7.500" fill="#fff"/><circle cx="46" cy="69" r="3" fill="#25304d"/><circle cx="70" cy="69" r="3" fill="#25304d"/>
    <path d="M37 66a9 9 0 0 1 18 0zM61 66a9 9 0 0 1 18 0z" fill="#8a9cbe"/><path d="M53 82c3-3 7-3 10 0" stroke="#48577a" stroke-width="3" stroke-linecap="round" fill="none"/>`,
  // A round traveller whose nose is a steady needle.
  compass: `
    <path d="M44 100v9M74 100v9" stroke="#1d7f74" stroke-width="6" stroke-linecap="round"/>
    <circle cx="59" cy="13" r="6" fill="none" stroke="#8ff0de" stroke-width="4"/>
    <circle cx="59" cy="62" r="42" fill="#2bb3a3"/><circle cx="59" cy="62" r="33" fill="#e4fffa"/>
    <path d="M59 32v5M59 87v5M29 62h5M84 62h5" stroke="#1d7f74" stroke-width="3" stroke-linecap="round"/>
    <circle cx="46" cy="55" r="4" fill="#10403b"/><circle cx="72" cy="55" r="4" fill="#10403b"/>
    <g class="needle"><path d="M59 44l6 20H53z" fill="#1d7f74"/><path d="M59 84l6-20H53z" fill="#8ff0de"/></g>
    <path d="M44 74c3 5 7 7 9 7M74 74c-3 5-7 7-9 7" stroke="#10403b" stroke-width="3" stroke-linecap="round" fill="none"/>`,
};
export const character = (name) => svg("0 0 120 114", CHARACTERS[name], `character ${name}`);

/* ---------- the night outside ---------- */

export function night() {
  const stars = Array.from({ length: 34 }, (_, i) =>
    `<circle cx="${(i * 137) % 400}" cy="${(i * 71) % 300}" r="${0.6 + (i % 3) * 0.4}" opacity="${0.35 + (i % 4) * 0.15}"/>`).join("");
  const el = svg("0 0 400 700", `
    <g fill="#dff5ff">${stars}</g>
    <path d="M326 62a24 24 0 1 1-26 34 21 21 0 0 0 26-34z" fill="#dff5ff" opacity=".9"/>
    <path d="M0 560c60-50 110-46 170-14s130 20 230-40v194H0z" fill="#142a5a"/>
    <path d="M0 620c90-44 160-20 220 2s120 10 180-20v98H0z" fill="#1b3770"/>`, "night");
  el.setAttribute("preserveAspectRatio", "xMidYMax slice");
  return el;
}
