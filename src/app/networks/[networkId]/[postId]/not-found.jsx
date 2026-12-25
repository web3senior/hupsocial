import PostNotFound from './_components/PostNotFound'
import styles from './page.module.scss'

export const metadata = { title: 'Post not found' }

export default function NotFound() {
  return (
    <div className={styles.page}>
      <PostNotFound />
    </div>
  )
}
