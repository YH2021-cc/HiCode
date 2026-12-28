// Share the exact PCM clicks with GPUI. Capture before React changes the switch state.
const urls = {
  press:new URL('./sounds/press.wav',import.meta.url).href,
  primary:new URL('./sounds/primary.wav',import.meta.url).href,
  tab:new URL('./sounds/tab.wav',import.meta.url).href,
  option:new URL('./sounds/option.wav',import.meta.url).href,
  on:new URL('./sounds/on.wav',import.meta.url).href,
  off:new URL('./sounds/off.wav',import.meta.url).href,
};
const players = new Map<keyof typeof urls,HTMLAudioElement>();
let previous:HTMLAudioElement|undefined;
function play(cue:keyof typeof urls){
  const audio=players.get(cue)??new Audio(urls[cue]);
  players.set(cue,audio);
  previous?.pause();
  previous=audio;
  audio.currentTime=0;
  void audio.play().catch(()=>{});
}
document.addEventListener('click',event=>{
  const el=event.target instanceof Element?event.target.closest('button,summary,[role=button],[role=switch],input[type=checkbox],input[type=radio],.dropdown-item,.ps-node,.route-name,.gpio-row'):null;
  if(!el||el.matches(':disabled,[aria-disabled=true],.disabled'))return;
  if(el instanceof HTMLInputElement&&el.type==='checkbox')play(el.checked?'on':'off');
  else if(el.matches('[role=switch],.dcmi-switch,.switch'))play(el.matches('[aria-checked=true],.checked,.on')?'off':'on');
  else if(el.matches('.primary,.btn-primary,.finish,.hero-cta'))play('primary');
  else if(el.closest('[role=tab],.uart-tabs,.dcmi-tabs,.route-tabs,.config-tabs,.tabs,nav,summary'))play('tab');
  else if(el.matches('.dropdown-trigger,.dropdown-item,input[type=radio],.ps-node,.route-name,.gpio-row'))play('option');
  else play('press');
},true);
