import { mockApi } from './mock'
import type { SteamVaultApi } from '../types'

const real = (window as any).steamvault as SteamVaultApi | undefined

/** 有 Electron 桥接就用真实实现，否则退回浏览器预览数据 */
export const api: SteamVaultApi = real && real.isElectron ? real : mockApi
export const isElectron = Boolean(real && real.isElectron)
