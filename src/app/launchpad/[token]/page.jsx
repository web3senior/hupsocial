import CoinPage from './_components/CoinPage'

export default async function Page({ params }) {
  const { token } = await params
  return <CoinPage token={token} />
}
