import { http } from './client'
import type { MarketItem } from './types'

export interface BuyerMerchant {
  seller_id: number
  /** 卖家登录账号（邮箱）；无挂单时也可从 listings[].seller_account 取 */
  seller_account?: string
  added_at: string
  listings: MarketItem[]
}

export const merchants = {
  list: () => http.get<BuyerMerchant[] | null>('/api/buyer/merchants'),
  listings: () => http.get<MarketItem[] | null>('/api/buyer/merchants/listings'),
  add: (sellerID: number) => http.put<unknown>(`/api/buyer/merchants/${sellerID}`),
  remove: (sellerID: number) => http.del<unknown>(`/api/buyer/merchants/${sellerID}`),
}
