import {readFile,writeFile} from 'node:fs/promises';

const base=new URL('../design/',import.meta.url);
const tokens=JSON.parse(await readFile(new URL('design-tokens.ic.json',base),'utf8'));
const name=key=>'--ic-'+key.replaceAll('/','-').toLowerCase();
const declarations=[];
const add=(key,value)=>declarations.push(`  ${name(key)}: ${value};`);
const resolve=path=>path.split('.').reduce((value,key)=>value[key],tokens);
const value=(path,unit='')=>{const entry=resolve(path);return (typeof entry==='object'?(entry.light?.hex??entry.light):entry)+unit;};
for(const [key,entry] of Object.entries(tokens.colors))add(key,tokens.appearance.colorOverrides[key]?.light||entry.light.hex);
for(const [key,entry] of Object.entries(tokens.typography.variables))add(key,typeof entry==='string'?JSON.stringify(entry):entry+(key.startsWith('font-weight/')?'':'px'));
for(const section of ['radii','spacing'])for(const [key,entry] of Object.entries(tokens[section].variables))add(key,entry+'px');
for(const [key,entry] of Object.entries(tokens.appearance.colors))add('appearance/'+key,entry.light);
const button=tokens.buttons.button,icon=tokens.buttons.iconButton;
add('button-radius',value(button.radiusToken,'px'));
add('button-height',value(button.minHeightToken,'px'));
add('button-padding',value(button.horizontalPaddingToken,'px'));
add('button-outlined-border',value(tokens.buttons.outlined.borderToken));
add('icon-radius',value(icon.radiusToken,'px'));
add('icon-size',value(icon.sizeToken,'px'));
for(const [component,config] of Object.entries(tokens.surfaces))for(const [key,path] of Object.entries(config))add(component+'/'+key.replace('Token',''),value(path,key==='radiusToken'?'px':''));
add('modal-radius',tokens.modal.radiusPx+'px');
add('modal-padding',value(tokens.modal.paddingToken,'px'));
add('modal-gap',value(tokens.modal.actionGapToken,'px'));
add('modal-shadow',tokens.modal.shadow.light);
for(const [key,color] of Object.entries(tokens.roadmap.colors))add('roadmap/'+key,color);
for(const [key,size] of Object.entries(tokens.roadmap.dimensions))add('roadmap/'+key,size+'px');
add('chip-active-background',value(tokens.chip.activeBackgroundToken));
add('chip-active-border',value(tokens.chip.activeBorderToken));
const snackbar=tokens.snackbar;
add('snackbar-background',value(snackbar.backgroundToken));
add('snackbar-foreground',value(snackbar.foregroundToken));
add('snackbar-duration-ms',snackbar.durationMs);
const scrollbar=tokens.scrollbar;
add('scrollbar-thumb-size',scrollbar.thumbSizePx+'px');
add('scrollbar-inset',scrollbar.insetPx+'px');
add('scrollbar-thumb-color',scrollbar.thumbColor);
add('scrollbar-track-color',scrollbar.trackColor);
add('scrollbar-hide-delay-ms',scrollbar.hideDelayMs);
add('scrollbar-fade-duration',scrollbar.fadeDurationMs+'ms');
const toggle=tokens.toggle;
for(const [key,size] of Object.entries(toggle.dimensions))add('toggle/'+key,size+'px');
const toggleVariable=key=>'toggle/'+key.replace('Token','').replace(/[A-Z]/g,char=>'-'+char.toLowerCase());
for(const [key,path] of Object.entries(toggle.states)){
  const token=path.startsWith('toggle.states.')
    ? `var(${name(toggleVariable(path.split('.').at(-1)))})`
    : value(path);
  add(toggleVariable(key),token);
}

const stylesheet=new URL('style.css',base);
const css=await readFile(stylesheet,'utf8');
const start=css.indexOf('/* BEGIN DESIGN TOKENS */');
const endMarker='/* END DESIGN TOKENS */';
const end=css.indexOf(endMarker,start);
if(start!==0||end<0)throw new Error('В design/style.css отсутствует блок токенов');
const generated=['/* BEGIN DESIGN TOKENS */',':root {',...declarations,'}','/* END DESIGN TOKENS */'].join('\n');
await writeFile(stylesheet,generated+css.slice(end+endMarker.length));
console.log('Обновлен блок токенов в design/style.css.');
