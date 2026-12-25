import { mkdir, writeFile } from 'node:fs/promises';

// Editable vector reference boards for import into Figma.
const out = new URL('../figma-farm-flows/', import.meta.url);
await mkdir(out, { recursive: true });
const c = { bg: '#F7F9FC', white: '#FFFFFF', ink: '#12233F', muted: '#667085', blue: '#2F6BFF', soft: '#EEF4FF', border: '#E4EAF2' };
const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const rect = (x,y,w,h,fill=c.white,stroke=c.border,r=18) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`;
const text = (x,y,s,size=14,fill=c.ink,weight=500) => `<text x="${x}" y="${y}" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}">${esc(s)}</text>`;
const pin = (x,y) => `<g transform="translate(${x} ${y})"><path d="M0 -12a10 10 0 0 0-10 10c0 8 10 18 10 18S10 6 10-2A10 10 0 0 0 0-12Z" fill="${c.blue}"/><circle cy="-2" r="3.5" fill="white"/></g>`;
const header = (title, sub) => rect(18,22,42,42,c.white,c.border,21)+text(31,50,'‹',27,c.blue,700)+text(72,48,title,23,c.ink,800)+text(72,72,sub,12,c.muted);
const button = (y,label) => rect(18,y,354,54,c.blue,c.blue,27)+text(195-label.length*4,y+33,label,16,c.white,700);
const farm = (y,name,place,selected=false) => rect(18,y,354,78,selected?c.soft:c.white,selected?c.blue:c.border)+rect(30,y+17,42,42,c.soft,c.soft,21)+pin(51,y+35)+text(84,y+31,name,16,c.ink,800)+text(84,y+53,place,13,c.muted)+text(342,y+45,selected?'✓':'○',20,selected?c.blue:c.muted,700);
const wrap = (name,body) => `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="800" viewBox="0 0 390 800"><title>${name}</title>${rect(0,0,390,800,c.bg,c.border,0)}${body}</svg>`;
const screens = [
  ['01-my-farms', wrap('My farms',header('My farms','Your saved field locations')+
    farm(104,'Paddy field','Akloor, Telangana')+farm(194,'Cotton field','Mothe, Telangana')+
    text(22,312,'Each farm has its own map pin.',13,c.muted)+button(724,'Add a farm'))],
  ['02-add-farm', wrap('Add a farm',header('Add a farm','Place the pin on your field')+
    text(20,112,'Farm name',14,c.muted,700)+rect(18,124,354,52)+text(34,156,'Paddy field',16)+
    text(20,207,'Village or nearby place',14,c.muted,700)+rect(18,219,354,52)+text(34,251,'Akloor, Telangana',16)+
    rect(18,287,354,230,'#E6F0DD',c.border)+
    '<path d="M20 340L370 448M80 288L215 517M20 468L370 327" stroke="#FFFFFF" stroke-width="12" fill="none"/>'+
    '<path d="M20 340L370 448M80 288L215 517M20 468L370 327" stroke="#D3DCE5" stroke-width="2" fill="none"/>'+
    pin(195,393)+text(30,504,'Illustrative map',11,c.muted)+
    rect(18,530,354,44,c.soft,c.blue,16)+text(35,558,'✓  Field pin confirmed',14,c.blue,700)+
    text(20,608,'Landmark (optional)',14,c.muted,700)+rect(18,620,354,52)+text(34,652,'Near canal bridge',15)+button(724,'Save farm'))],
  ['03-worker-booking', wrap('Worker booking',header('Work details','Choose the field for this work')+
    text(20,110,'Where is the work?',18,c.ink,800)+farm(125,'Paddy field','Akloor, Telangana',true)+farm(215,'Cotton field','Mothe, Telangana')+
    text(22,325,'+  Manage farms',15,c.blue,700)+rect(18,351,354,64)+text(34,379,'Work date',14,c.muted)+text(34,399,'Tomorrow',15,c.ink,700)+button(724,'Review request'))],
  ['04-tractor-booking', wrap('Tractor booking',header('Book a tractor','Choose the farm and time')+
    text(20,110,'Where is the work?',18,c.ink,800)+farm(125,'Paddy field','Akloor, Telangana',true)+farm(215,'Cotton field','Mothe, Telangana')+
    text(22,325,'+  Manage farms',15,c.blue,700)+rect(18,351,354,64,c.soft,c.border)+text(34,379,'Schedule later',15,c.ink,700)+text(34,400,'Choose date and time',13,c.muted)+button(724,'Continue to job details'))],
];
for (const [name, svg] of screens) await writeFile(new URL(`${name}.svg`, out), svg);
const board = `<svg xmlns="http://www.w3.org/2000/svg" width="1662" height="860" viewBox="0 0 1662 860"><rect width="1662" height="860" fill="#E8EDF5"/>${screens.map(([name,svg],i) => text(20+i*412,30,name,16,c.ink,700)+`<g transform="translate(${20+i*412} 44)">${svg.replace(/^<svg[^>]*>/,'').replace(/<\/svg>$/,'')}</g>`).join('')}</svg>`;
await writeFile(new URL('my-farms-board.svg', out), board);
