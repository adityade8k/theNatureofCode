import {icons} from './icons.js';
export const $ = selector => document.querySelector(selector);
export function el(tag,className,text) {
  const part=document.createElement(tag);
  if(className)part.className=className;
  if(text!==undefined)part.textContent=text;
  return part;
}
export function button(label,action,cls='quiet') {
  const b=el('button',cls,label);
  b.type='button';
  if(action)b.addEventListener('click',action);
  return b;
}
export function svg(tag,attrs={}) {
  const part=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value]of Object.entries(attrs))part.setAttribute(key,String(value));
  return part;
}
export function size(part,width,height) {
  part.style.width=width+'px';part.style.height=height+'px';
}
export function position(part,x,y) {
  part.style.left=x+'px';part.style.top=y+'px';
}
export function plainNote(text) {return (text||'').replace(/\*([^*]+)\*\[([^\]]+)\]/g,'$1');}
export function richNote(text) {
  const out=document.createDocumentFragment(), pattern=/\*([^*]+)\*\[(https?:\/\/[^\]]+)\]/g;
  let i=0;
  for(const found of String(text).matchAll(pattern)){
    out.append(document.createTextNode(text.slice(i,found.index)));
    const a=el('a','',found[1]);a.href=found[2];a.target='_blank';a.rel='noopener noreferrer';out.append(a);i=found.index+found[0].length;
  }
  out.append(document.createTextNode(String(text).slice(i)));return out;
}

export function icon(name) {
  const image=svg('svg',{class:'icon',viewBox:'0 0 24 24','aria-hidden':'true',
    fill:'none',stroke:'currentColor','stroke-width':1.8,'stroke-linecap':'round','stroke-linejoin':'round'});
  for(const [tag,attrs] of icons[name])image.append(svg(tag,attrs));
  return image;
}
export function renderIcons() {
  for(const target of document.querySelectorAll('[data-icon]'))target.replaceWith(icon(target.dataset.icon));
}
