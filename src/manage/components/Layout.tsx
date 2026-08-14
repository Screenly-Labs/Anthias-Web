// The chrome around every management page: navbar, container, footer.
// Structure only, so the stylesheet does the work.

import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useState } from 'react'

import { BASE, appUrl } from '../../platform/paths.ts'
import { useSettings } from '../state.tsx'

export function Layout() {
  const [open, setOpen] = useState(false)
  const settings = useSettings()
  const navigate = useNavigate()

  return (
    <>
      <nav className="app-nav fixed top-0 inset-x-0 z-50">
        <div className="app-container flex flex-wrap items-center gap-3 py-3">
          <a
            href={`${BASE}manage`}
            className="app-nav-brand"
            onClick={(event) => {
              event.preventDefault()
              navigate('/manage')
            }}
          >
            <img src={appUrl('icons/logo-full.svg')} alt="Anthias" />
          </a>

          <button
            className="app-nav-toggler ml-auto lg:hidden"
            type="button"
            aria-expanded={open}
            aria-controls="navbarNav"
            aria-label="Toggle navigation"
            onClick={() => setOpen((value) => !value)}
          >
            <i className="ti ti-menu-2" />
          </button>

          <div
            className={`basis-full lg:basis-auto lg:ml-auto ${
              open ? 'block' : 'hidden lg:block'
            }`}
            id="navbarNav"
          >
            <ul className="app-nav-items flex flex-col lg:flex-row lg:items-center lg:gap-1">
              <NavItem to="/manage" icon="ti-playlist" end onNavigate={setOpen}>
                Schedule
              </NavItem>
              <NavItem
                to="/manage/settings"
                icon="ti-settings"
                onNavigate={setOpen}
              >
                Settings
              </NavItem>

              <li className="app-tab-item hidden lg:block" aria-hidden="true">
                <span className="divider-vertical" />
              </li>

              <NavItem
                to="/manage/system"
                icon="ti-activity"
                onNavigate={setOpen}
              >
                System info
              </NavItem>

              <li className="app-tab-item">
                <a
                  href={BASE}
                  className="app-tab-link"
                  onClick={(event) => {
                    event.preventDefault()
                    setOpen(false)
                    navigate('/')
                  }}
                  title="Return to playback"
                >
                  <i className="ti ti-player-play" />
                  <span>Play</span>
                </a>
              </li>
            </ul>
          </div>
        </div>
      </nav>

      <main>
        <Outlet />
      </main>

      <footer className="app-container" style={{ padding: '2rem 0 3rem' }}>
        <p style={{ margin: 0, opacity: 0.5, fontSize: '0.8rem' }}>
          Anthias Web{settings.player_name ? ` · ${settings.player_name}` : ''}
        </p>
      </footer>
    </>
  )
}

function NavItem({
  to,
  icon,
  end,
  children,
  onNavigate,
}: {
  to: string
  icon: string
  end?: boolean
  children: string
  onNavigate: (open: boolean) => void
}) {
  return (
    <li className="app-tab-item">
      <NavLink
        to={to}
        end={end}
        className={({ isActive }) =>
          `app-tab-link${isActive ? ' active' : ''}`
        }
        onClick={() => onNavigate(false)}
      >
        <i className={`ti ${icon}`} />
        <span>{children}</span>
      </NavLink>
    </li>
  )
}
