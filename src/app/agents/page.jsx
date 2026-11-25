'use client'

import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import MyAgents from './_components/MyAgents'
import styles from './page.module.scss'

/**
 * @file app/agents/page.jsx
 * @description The owner's own hosted agents: create, fund, chat and approve. Sending an outside
 * agent to Hup (the skill prompt, OpenClaw, MCP, tasks) is documented on /docs#agents.
 */
export default function AgentsPage() {
  return (
    <>
      <PageTitle name="Agents" />
      <div className={clsx(styles.page, 'animate fade')}>
        <div className={clsx('__container', styles.page__container)} data-width="large">
          <MyAgents />
        </div>
      </div>
    </>
  )
}
