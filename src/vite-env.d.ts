/// <reference types="vite/client" />

// 静态资源导入的类型声明（vite 会把小文件内联成 base64，大文件输出成单独文件）
declare module '*.png' {
  const src: string
  export default src
}
declare module '*.jpg' {
  const src: string
  export default src
}
declare module '*.jpeg' {
  const src: string
  export default src
}
declare module '*.svg' {
  const src: string
  export default src
}
declare module '*.ico' {
  const src: string
  export default src
}
