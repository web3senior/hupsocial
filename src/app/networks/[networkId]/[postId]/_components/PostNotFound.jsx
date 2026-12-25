import clsx from 'clsx'
import NotFoundMessage from '@/components/ui/NotFoundMessage'
import PostTitleRow from './PostTitleRow'
import styles from './PostDetails.module.scss'

/**
 * The post page with no post to show: the link is wrong, or the author deleted it. Keeps the page's
 * own frame because phones hide the header and tab bar here, which leaves the title row's arrow as
 * the way back. Shared by the route's not-found.jsx and PostDetails, whose post can go while open.
 * @param {Object} props
 * @param {boolean} [props.isDeleted] The reader has just deleted it, so there is nothing to guess.
 */
export default function PostNotFound({ isDeleted = false }) {
  return (
    <div className={styles.post}>
      <div className={clsx('__container', styles.title)} data-width="small">
        <PostTitleRow post={null} isMissing />
      </div>

      <div className={clsx('__container', styles.page__container)} data-width="small">
        {isDeleted ? (
          <NotFoundMessage as="h2" title="This post was deleted" />
        ) : (
          <NotFoundMessage as="h2" code="404" title="Post not found">
            It may have been deleted, or the link may be wrong.
          </NotFoundMessage>
        )}
      </div>
    </div>
  )
}
