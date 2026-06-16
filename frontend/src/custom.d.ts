declare module '*.png';
declare module '*.jpg';
declare module '*.jpeg';
declare module '*.jfif';
declare module '*.gif';
declare module '*.mp3';
declare module '*.mp4';
declare module '*.svg';
declare module '*.css';
declare module '*.css' {
  const src: string;
  export default src;
}
declare module '*.svg?react' {
  import * as React from 'react';
  const ReactComponent: React.FC<React.SVGProps<SVGSVGElement>>;
  export default ReactComponent;
}
