import {el,button,icon} from './ui.js';

const fonts={sans:['Sans serif','var(--sans)'],script:['Altesse','var(--title)'],
  serif:['Georgia','Georgia, serif'],mono:['Monospace','var(--mono)']};
const presets={
  title:{font:'script',min:32,max:200}, heading:{font:'sans',min:18,max:96,bold:true},
  note:{font:'sans',min:10,max:72}
};

export function textStyle(value={},kind='note') {
  const preset=presets[kind];
  const size=Number(value.size);
  return {font:Object.hasOwn(fonts,value.font)?value.font:preset.font,
    size:size>0?Math.min(preset.max,Math.max(preset.min,Math.round(size))):null,
    bold:value.bold??!!preset.bold,italic:!!value.italic,underline:!!value.underline};
}
export function formatText(element,style,kind='note') {
  const value=textStyle(style,kind);
  const rule=element.style;
  rule.fontFamily=fonts[value.font][1];
  rule.fontSize=value.size?value.size+'px':'';
  rule.fontWeight=value.bold?'700':'400';
  rule.fontStyle=value.italic?'italic':'normal';
  rule.textDecoration=value.underline?'underline':'none';
}

// A block has one style, so text and links stay in their original plain-text format.
export function formattingControls(input,initial,kind='note') {
  const value=textStyle(initial,kind),{min,max}=presets[kind];
  const group=el('div','format-tools'),font=el('select'),size=el('input');
  const familyLabel=el('label','','Font'),sizeLabel=el('label','','Size (px)');
  for(const [key,[name]] of Object.entries(fonts))font.add(new Option(name,key));
  font.value=value.font;
  Object.assign(size,{type:'number',min,max,step:1,placeholder:'Auto',value:value.size??''});
  size.title='Choose '+min+'–'+max+' px or leave blank for automatic sizing';
  familyLabel.append(font);sizeLabel.append(size);
  group.append(familyLabel,sizeLabel);
  const render=()=>{
    value.font=font.value;value.size=size.valueAsNumber||null;
    // Keep the editing field legible, even for a very large display heading.
    const minimum=value.font==='script'?28:15;
    formatText(input,{...value,size:Math.min(32,Math.max(minimum,value.size||16))});
  };
  for(const name of ['Bold','Italic','Underline']){
    const key=name.toLowerCase();
    const action=button('',()=>{
      value[key]=!value[key];
      action.setAttribute('aria-pressed',value[key]);
      render();
    },'tool');
    action.title=name;action.setAttribute('aria-label',name);
    action.setAttribute('aria-pressed',value[key]);action.append(icon(name));
    group.append(action);
  }
  font.onchange=render;size.oninput=render;render();
  return {group,read:()=>textStyle(value,kind)};
}

// Built-in text and user annotations share a surface below the anchored title.
// Pins are relative to that surface. Reflowing the title moves the whole surface.
export function layoutCover(items,width,compact) {
  const profile=compact?'compact':'wide';
  const introX=Math.min(292,Math.round(width*.24));
  let bottom=0;
  for(const item of items){
    const pin=item.source.positions?.[profile];
    const intro=item.source.field==='description';
    const sideBySide=intro&&!compact && items[0].x+items[0].width+18<=introX;
    const left=pin?.x??(sideBySide?introX:0);
    item.x=Math.max(0,Math.min(left,width-item.width));
    item.y=Math.max(0,pin?.y??(sideBySide||!bottom?0:bottom+18));
    bottom=Math.max(bottom,item.y+item.height);
  }
  return bottom;
}
