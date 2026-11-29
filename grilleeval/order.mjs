// D1.106 · Ordre des élèves : tri alphabétique (prénom ou nom) et classement par résultat.
// Reprend la logique de la version Flutter (StudentNameOrder, ranking()).
import {pupilResult} from './analysis.mjs?v=D1.111';

const EXTRA={'ł':'l','ø':'o','đ':'d','ð':'d','ħ':'h','ı':'i','ß':'ss','æ':'ae','œ':'oe','þ':'th'};
// Accents sans effet sur la position : « Šarović » se range avec les S, pas après le Z.
export function sortFold(value){return String(value||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[łøđðħıßæœþ]/g,c=>EXTRA[c]).replace(/\s+/g,' ').trim();}
const collator=new Intl.Collator('fr',{sensitivity:'base',numeric:true});
// « Nom, Prénom » : la virgule sépare les deux parties ; sinon prénom = premier mot, nom = dernier mot.
export function firstNameKey(name){const f=sortFold(name);if(!f)return '';if(f.includes(',')){const after=f.split(',').slice(1).join(',').trim();if(after)return after.split(' ')[0];}return f.split(' ')[0];}
export function lastNameKey(name){const f=sortFold(name);if(!f)return '';if(f.includes(',')){const before=f.split(',')[0].trim();if(before)return before;}return f.split(' ').at(-1);}
export function compareNames(a,b,by='first'){const key=by==='last'?lastNameKey:firstNameKey;return collator.compare(key(a.name),key(b.name))||collator.compare(sortFold(a.name),sortFold(b.name))||String(a.id).localeCompare(String(b.id));}
export function sortedByName(students,by='first'){return [...students].sort((a,b)=>compareNames(a,b,by));}
// Même arrondi que la version Flutter : deux résultats égaux à l’écran ont le même rang.
const rounded=v=>Math.round(v*1e4)/1e4;
// Classement : élèves complets du meilleur au moins bon (ex æquo dans l’ordre actuel),
// puis les résultats provisoires, puis les absents.
export function rankedStudents(d){
 const rows=d.students.map((p,i)=>({p,i,r:pupilResult(d,p.id)}));
 const done=rows.filter(x=>x.r.complete&&x.r.percent!=null).sort((a,b)=>rounded(b.r.percent)-rounded(a.r.percent)||a.i-b.i);
 const pending=rows.filter(x=>!x.r.absent&&!(x.r.complete&&x.r.percent!=null)),absent=rows.filter(x=>x.r.absent);
 return [...done,...pending,...absent].map(x=>x.p);
}
// Rang de chaque élève complet (1, 2, 2, 4 …) ; les autres n’ont pas de rang.
export function ranks(d){const out=new Map();let prev=null,rank=0,i=0;for(const p of rankedStudents(d)){const r=pupilResult(d,p.id);if(!(r.complete&&r.percent!=null))break;i++;const v=rounded(r.percent);if(v!==prev)rank=i;prev=v;out.set(p.id,rank);}return out;}
// La liste est-elle actuellement classée ? (au moins deux résultats complets)
export function isRanked(d){if(ranks(d).size<2)return false;const order=rankedStudents(d);return order.every((p,i)=>p.id===d.students[i].id);}
