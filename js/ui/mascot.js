import { raw } from '../core/html.js';
// "Pebble": a small seated stone with a minimal face. States only ever look calm, curious or quietly pleased — never sad or disappointed.
//   idle: slow breathing   working: eyes closed, soft ring   hint: one eye open, small spark   glad: gentle smile, tiny nod   rest: eyes closed, still
export function mascotSVG(state = 'idle', size = 72) {
  const eyes = {
    idle: '<path d="M26 37q3.5 3 7 0M43 37q3.5 3 7 0" class="m-eye"/>',
    working: '<path d="M26 37q3.5 3 7 0M43 37q3.5 3 7 0" class="m-eye"/>',
    hint: '<path d="M26 37q3.5 3 7 0" class="m-eye"/><circle cx="46.5" cy="36.5" r="2.1" class="m-pupil"/>',
    glad: '<path d="M26 38q3.5-3.2 7 0M43 38q3.5-3.2 7 0" class="m-eye"/>',
    rest: '<path d="M26 37q3.5 3 7 0M43 37q3.5 3 7 0" class="m-eye"/>',
  }[state] || '';
  const mouth = state === 'glad' ? '<path d="M34 46q4 3.4 8 0" class="m-mouth"/>' : '<path d="M35 46.5h6" class="m-mouth"/>';
  const extra = state === 'working' ? '<circle cx="38" cy="38" r="33" class="m-ring"/>' : state === 'hint' ? '<path d="M60 13v6M57 16h6" class="m-spark"/>' : '';
  return raw(`<svg class="mascot" data-state="${state}" width="${size}" height="${size}" viewBox="0 0 76 76" role="img" aria-label="Pebble, a small meditating stone">
${extra}<g class="m-body">
<ellipse cx="38" cy="66" rx="24" ry="5" class="m-shadow"/>
<path d="M12 56c-3-14 3-34 17-40 9-3.800 21-2 28 7 7 9 9 22 7 33-1 5-6 7-12 7H24c-8 0-11-2-12-7z" class="m-stone"/>
<path d="M20 58q18 4 38 0" class="m-lap"/>
<path d="M22 27q4-9 14-10" class="m-shine"/>
${eyes}${mouth}</g></svg>`);
}
