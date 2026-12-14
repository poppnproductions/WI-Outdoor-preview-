// Fish. Hunt. Play. — the approved 3D games open full screen on their own page (/games/play.html) so phones get all the room.
import { esc, setMeta, store } from './app.js';
import { crumbs, adSlot } from './ui.js';
export async function hub(main) {
  setMeta('Fish. Hunt. Play.', 'Free 3D Wisconsin fishing and hunting games for kids and adults.');
  const best = store.get('games_best', null);
  main.innerHTML = `<div class="wrap sec">${crumbs([['Games']])}
   <section class="card" style="padding:26px;background:linear-gradient(130deg,#14261c,#1f4a35 60%,#2d6a4c);color:#fff">
    <h1 class="gtitle">Fish. Hunt. Play.</h1><p style="max-width:40em">Two free 3D Wisconsin games. Kids, Easy, Medium and Real-life levels. No account needed, no ads inside the game, nothing to download.</p>
    <div class="row" style="margin-top:12px"><a class="btn pri" href="/games/play.html#fish" data-native>Play fishing</a><a class="btn" href="/games/play.html#hunt" data-native>Play hunting</a></div></section>
   <div class="two" style="margin-top:16px">
    <div class="card pad"><h2>Fishing</h2><p>Backyard dock (panfish and bass all year), Lake Winnebago from a boat, the Wolf River and ice fishing. Watch the bobber arrow, set the hook and reel them in.</p></div>
    <div class="card pad"><h2>Hunting</h2><p>Safe, non-graphic deer hunting with a compass, a cabin to return to, and Wisconsin DNR safety reminders. Look around, wait for a clean shot, and learn blaze-orange and safety rules.</p></div></div>
   ${best ? `<p class="mute">Your best on this device: ${esc(JSON.stringify(best))}</p>` : ''}
   <p class="small mute">Games are for fun and learning. Real seasons, limits and safety rules come from the <a href="/dnr-licensing">Wisconsin DNR</a>.</p>${adSlot('kids')}</div>`;
}
export async function play(main, which) { location.replace('/games/play.html#' + which); }
