import { getChainIconUrl } from '@/lib/chains'

/** A network as a choice in a Select, with its logo. */
export const networkOption = ({ id, name }) => {
  const icon = getChainIconUrl(id)
  return { value: id, label: name, icon: icon && <img src={icon} alt="" width={20} height={20} /> }
}
