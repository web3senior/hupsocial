import Hupi from '@/components/hupi/Hupi'
import { ASSISTANT_NAME } from '@/config/hupi'

export const metadata = {
  title: ASSISTANT_NAME,
}

export default function AssistantPage() {
  return <Hupi />
}
