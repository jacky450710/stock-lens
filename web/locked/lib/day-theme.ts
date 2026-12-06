export function taipeiTheme(now=new Date()){
 const hour=(now.getUTCHours()+8)%24;
 return hour>=6&&hour<18?'light':'dark';
}
