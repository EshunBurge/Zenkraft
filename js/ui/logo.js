import { raw } from '../core/html.js';
// Balancing river stones that form a letter Z: a flat stone for the top bar, two leaning stones for the diagonal, a wide stone for the base.
export const logoSVG = (size = 40, title = 'Zenkraft') => raw(`<svg class="logo" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${title}">
<ellipse cx="32" cy="55.5" rx="22" ry="6" fill="#293E50"/>
<ellipse cx="29" cy="40.5" rx="10.5" ry="5.6" transform="rotate(-38 29 40.5)" fill="#7198B5"/>
<ellipse cx="36.5" cy="27.5" rx="9.5" ry="5.2" transform="rotate(-38 36.5 27.5)" fill="#B8CDBE"/>
<ellipse cx="32" cy="13" rx="20" ry="5.8" fill="#293E50"/>
<ellipse cx="32" cy="9.6" rx="6" ry="2.6" fill="#7198B5" opacity=".0"/></svg>`);
