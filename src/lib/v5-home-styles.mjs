// Inline styles for home page elements that change state. Shared by the server-rendered components and the
// browser script (src/scripts/v5-home.ts), so both draw an element the same way.

export const heroLayer = on =>
  `position: absolute; inset: 0; transition: opacity 1.2s ease, visibility 1.2s; opacity: ${on ? 1 : 0}; visibility: ${on ? 'visible' : 'hidden'}`;
export const heroImage = (pos, on) =>
  `position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: ${pos}; display: block; transition: transform 7s ease-out; transform: scale(${on ? 1 : 1.08})`;
export const heroWord = on =>
  `transition: opacity .9s ease, transform 1.2s cubic-bezier(.2,.8,.2,1); opacity: ${on ? 1 : 0}; transform: translateY(${on ? 0 : 24}px)`;
export const heroButton = on =>
  `display: flex; align-items: center; gap: 12px; min-height: 40px; padding: 0; background: none; border: 0; cursor: pointer; font-family: Anuphan, sans-serif; color: #FFFFFF; text-shadow: 0 1px 10px rgba(0,0,0,.45); transition: all .3s; font-size: ${on ? '24px; font-weight: 700' : '15px; font-weight: 500; opacity: .85'}`;
export const heroDash = on =>
  `display: block; height: 3px; border-radius: 2px; transition: all .3s; background: ${on ? '#FF4D0D; width: 34px' : 'rgba(255,255,255,.8); width: 14px'}`;
export const heroProgress = index =>
  `height: 100%; background: #FF4D0D; transition: width .6s ease; width: ${(index + 1) * 25}%`;

export const themeButton = on =>
  `position: relative; overflow: visible; min-height: 168px; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 18px; border-radius: 18px; cursor: pointer; text-align: left; font-family: 'Anuphan', sans-serif; ${on ? 'background: #1F1A17; color: #FFFFFF; border: 1px solid #1F1A17; box-shadow: 0 12px 26px rgba(31,26,23,.18)' : 'background: #FFFFFF; color: #1F1A17; border: 1px solid #F3E3D3'}`;
export const themeIconBox = on =>
  `width: 104px; height: 104px; border-radius: 24px; overflow: hidden; display: flex; align-items: center; justify-content: center; background: #FFFFFF; box-shadow: ${on ? '0 10px 24px rgba(0,0,0,.28)' : '0 6px 16px rgba(217,72,15,.10)'}`;

export const chip = on =>
  on
    ? 'background: #1F1A17; color: #FFFFFF; border: 1px solid #1F1A17'
    : 'background: #FFFFFF; color: #1F1A17; border: 1px solid #EBCFB5';
export const groupChip = on => (on ? 'background: #D9480F; color: #FFFFFF; border: 1px solid #D9480F' : chip(false));
export const outingNav = on =>
  on
    ? 'background: #FFFFFF; color: #1F1A17; border: 1.5px solid #FFC24B'
    : 'background: transparent; color: #9C8678; border: 1.5px solid #F3E3D3; cursor: default';
export const outingTrack = index => `transform: translateX(calc(${-index} * (min(620px, 86vw) + 24px)))`;
