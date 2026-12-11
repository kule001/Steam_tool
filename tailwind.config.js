/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  corePlugins: {
    // 关闭 preflight，避免与 Ant Design 5 的基础样式互相覆盖
    preflight: false,
  },
  theme: {
    extend: {
      colors: {
        ink: {
          900: '#0a0e13',
          800: '#0f151d',
          700: '#131b25',
          600: '#18222e',
          500: '#21303f',
        },
        brand: '#5cb3ff',
      },
      fontFamily: {
        sans: ['"Microsoft YaHei UI"', '"PingFang SC"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Cascadia Mono"', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
}
