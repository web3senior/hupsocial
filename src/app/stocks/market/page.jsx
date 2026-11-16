import { redirect } from 'next/navigation'

// The market now sits beside the baskets on /stocks; this path stays for old links
export default function StockMarketPage() {
  redirect('/stocks')
}
