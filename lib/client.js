/**
 * dsh-delete-restart — Web 客户端。
 * dsh-delete-restart — Web client half.
 *
 * 注册以下插槽（宽松兼容策略，最近已按 0.4.1-alpha.2 核实）：
 *  - shell.overlay                           → 全局右上角重启按钮（所有页面可见）、底部多选操作条与 Toast
 *  - sidebar.workspaces.header.action        → 切换会话列表内多选删除模式
 *  - sidebar.session.row.leading             → 多选模式下在空闲会话前显示内联勾选框
 *  - sidebar.workspaces.session.row.action   → 行悬停一键移入回收站按钮（多选模式下隐藏）
 *  - sidebar.workspaces.session.menu.item    → 行菜单「删除对话」条目（order 500）
 *
 * Registers these slots (relaxed compatibility, last verified on 0.4.1-alpha.2):
 *  - shell.overlay                           → global top-right restart button (visible on all pages),
 *                                              compact inline batch-delete bar, and toast
 *  - sidebar.workspaces.header.action        → toggle inline multi-select mode in the session list
 *  - sidebar.session.row.leading             → inline checkbox per idle session row during multi-select
 *  - sidebar.workspaces.session.row.action   → one-click move-to-trash hover button (hidden in multi-select)
 *  - sidebar.workspaces.session.menu.item    → "删除对话" row menu entry (order 500)
 *
 * 纯 JavaScript + React.createElement；宿主平台模块通过 ModuleLoader `require`
 * 保持外部引用。删除操作调用插件自有 Host 路由将对话移入回收站，并通过 Toast
 * 提供一键撤销。
 * Plain JavaScript + React.createElement; host platform modules stay external
 * through the ModuleLoader `require`. Deletion moves sessions to trash via the
 * plugin's own Host routes, with one-click Undo toast.
 */
window.__ModuleLoader__.load({
  id: 'dsh-delete-restart',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const { createElement: h, useSyncExternalStore, useState, useEffect } = React
    const {
      Button, Tooltip, Toast,
      IconRefreshOutlineRegular, IconTrashOutlineRegular,
    } = require('@deepseek-ai/dsh-client-ui-primitives/client')

    const name = 'dsh-delete-restart'
    const inject = ['slots', 'sessions']

    const ROUTE_PREFIX = '/dsh-delete-restart'

    const CSS = `
@keyframes dshdr-spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
.dshdr-spinning{animation:dshdr-spin .75s linear infinite}

/* 位于 42px Windows 标题栏区域的全局右上角重启按钮 / Global top-right restart button seated in the 42px Windows caption strip */
.dshdr-titlebar-restart{
  position:fixed;
  top:0;
  right:12px;
  height:36px;
  width:36px;
  z-index:1000;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  border:none;
  border-radius:8px;
  background:transparent;
  color:var(--dsw-alias-label-secondary,currentColor);
  cursor:pointer;
  padding:0;
  margin:0;
  -webkit-app-region:no-drag;
  pointer-events:auto;
  transition:background-color 120ms ease,color 120ms ease,opacity 120ms ease;
}
html[data-windows-titlebar] .dshdr-titlebar-restart{
  top:0;
  right:calc(100vw - env(titlebar-area-x,0px) - env(titlebar-area-width,calc(100vw - 138px)));
  height:var(--dsh-windows-titlebar-height,42px);
  width:44px;
  border-radius:0;
}
html[data-windows-titlebar][data-fullscreen] .dshdr-titlebar-restart{
  right:8px;
}
html[data-platform="darwin"] .dshdr-titlebar-restart{
  top:8px;
  right:12px;
  height:28px;
  width:28px;
  border-radius:6px;
}
.dshdr-titlebar-restart:hover{
  background:color-mix(in srgb,currentColor 10%,transparent);
  color:var(--dsw-alias-label-primary,currentColor);
}
.dshdr-titlebar-restart:active{
  background:color-mix(in srgb,currentColor 16%,transparent);
}
.dshdr-titlebar-restart:focus-visible{
  outline:1.5px solid var(--dsw-alias-brand-primary,#4d6bfe);
  outline-offset:-2px;
}
.dshdr-titlebar-restart[disabled]{
  opacity:.72;
  cursor:default;
  pointer-events:none;
}

/* 侧边栏头部切换按钮激活态 / Header toggle button active state */
.dshdr-header-active{
  color:#e5484d !important;
  background:color-mix(in srgb,#e5484d 14%,transparent) !important;
}

/* 行悬停删除按钮 / Row hover delete button */
.dshdr-icon-btn{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  width:22px;
  height:22px;
  border:none;
  border-radius:6px;
  background:transparent;
  color:inherit;
  opacity:.65;
  cursor:pointer;
  padding:0;
  flex:none;
  transition:background-color 120ms ease,color 120ms ease,opacity 120ms ease;
}
.dshdr-icon-btn:hover{
  opacity:1;
  background:color-mix(in srgb,currentColor 10%,transparent);
}
.dshdr-icon-btn--danger:hover{
  color:#e5484d;
  background:color-mix(in srgb,#e5484d 12%,transparent);
}

/* 行上下文菜单条目 / Row context menu entry */
.dshdr-menu-item{
  display:block;
  width:100%;
  text-align:left;
  background:none;
  border:none;
  color:inherit;
  font:inherit;
  padding:6px 12px;
  cursor:pointer;
}
.dshdr-menu-item:hover{
  background:color-mix(in srgb,currentColor 10%,transparent);
}

/* 位于 sidebar.session.row.leading 的内联红色圆角勾选框 / Inline red rounded checkbox in sidebar.session.row.leading */
.dshdr-check-wrap{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  width:16px;
  height:16px;
  padding:0;
  margin:0;
  border:none;
  background:transparent;
  cursor:pointer;
  flex:none;
}
.dshdr-check{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  width:15px;
  height:15px;
  border-radius:4px;
  border:1.5px solid #e5484d;
  background:color-mix(in srgb,#e5484d 10%,transparent);
  color:#fff;
  box-sizing:border-box;
  box-shadow:0 0 0 1px color-mix(in srgb,#e5484d 12%,transparent);
  transition:background-color 120ms ease,border-color 120ms ease,transform 100ms ease,box-shadow 120ms ease;
}
.dshdr-check-wrap:hover .dshdr-check{
  background:color-mix(in srgb,#e5484d 22%,transparent);
  border-color:#d93d42;
  transform:scale(1.06);
}
.dshdr-check--on{
  background:#e5484d;
  border-color:#e5484d;
  box-shadow:0 0 0 2px color-mix(in srgb,#e5484d 24%,transparent);
}
.dshdr-check-wrap:hover .dshdr-check--on{
  background:#d93d42;
  border-color:#d93d42;
}

/* 固定在左侧边栏底部的紧凑多选操作条 / Compact inline action bar anchored at the bottom of the left sidebar */
.dshdr-select-bar{
  position:fixed;
  left:10px;
  bottom:52px;
  width:calc(var(--dsh-windows-sidebar-width,280px) - 20px);
  max-width:400px;
  min-width:224px;
  z-index:80;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:6px;
  padding:6px 8px 6px 10px;
  border-radius:10px;
  background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base,#1f2329));
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 12%,transparent));
  box-shadow:0 8px 24px rgba(0,0,0,.18),0 1px 3px rgba(0,0,0,.08);
  color:var(--dsw-alias-label-primary,currentColor);
  font-size:12px;
  line-height:1;
  box-sizing:border-box;
  backdrop-filter:blur(12px);
}
.dshdr-select-count{
  font-size:12px;
  font-weight:500;
  white-space:nowrap;
  opacity:.85;
}
.dshdr-select-actions{
  display:inline-flex;
  align-items:center;
  gap:4px;
  flex:none;
}
.dshdr-bar-btn{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  height:24px;
  padding:0 8px;
  border:none;
  border-radius:6px;
  background:transparent;
  color:var(--dsw-alias-label-secondary,currentColor);
  font:inherit;
  font-size:12px;
  cursor:pointer;
  white-space:nowrap;
  transition:background-color 120ms ease,color 120ms ease,opacity 120ms ease;
}
.dshdr-bar-btn:hover:not(:disabled){
  background:color-mix(in srgb,currentColor 10%,transparent);
  color:var(--dsw-alias-label-primary,currentColor);
}
.dshdr-bar-btn:disabled{
  opacity:.4;
  cursor:default;
}
.dshdr-bar-btn--danger{
  background:color-mix(in srgb,#e5484d 14%,transparent);
  color:#e5484d;
  font-weight:500;
}
.dshdr-bar-btn--danger:hover:not(:disabled){
  background:#e5484d;
  color:#fff;
}
.dshdr-bar-close{
  width:24px;
  padding:0;
}
`

    /** 兼容 useSyncExternalStore 的最小可观察状态存储。 / Minimal observable store compatible with useSyncExternalStore. */
    function createStore(initial) {
      let state = initial
      const listeners = new Set()
      return {
        getSnapshot: () => state,
        subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
        set: (next) => { state = next; for (const listener of [...listeners]) listener() },
      }
    }

    async function request(path, init) {
      const res = await fetch(`${ROUTE_PREFIX}${path}`, init)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.ok === false) {
        throw new Error(typeof data.error === 'string' ? data.error : `HTTP ${res.status}`)
      }
      return data
    }
    const post = (path, body) => request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    })
    const get = (path) => request(path)

    /** 内联勾选框中使用的小号清晰对勾 SVG。 / Small crisp checkmark SVG used inside inline checkboxes. */
    function CheckGlyph() {
      return h('svg', {
        width: 10,
        height: 10,
        viewBox: '0 0 12 12',
        fill: 'none',
        'aria-hidden': 'true',
      }, h('path', {
        d: 'M2.5 6.3L4.9 8.7L9.6 3.5',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }))
    }

    /** 内联操作条中使用的小号关闭（×）SVG。 / Small crisp close (×) SVG used on the inline action bar. */
    function CloseGlyph() {
      return h('svg', {
        width: 12,
        height: 12,
        viewBox: '0 0 12 12',
        fill: 'none',
        'aria-hidden': 'true',
      }, h('path', {
        d: 'M3 3L9 9M9 3L3 9',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
      }))
    }

    function apply(ctx) {
      const sessions = ctx.get('sessions')
      const ui = createStore({
        selectMode: false,
        selectedIds: [],
        deleting: false,
        restarting: false,
        toast: null,
        capabilities: null,
      })
      const useUi = () => useSyncExternalStore(ui.subscribe, ui.getSnapshot)
      const patch = (part) => ui.set({ ...ui.getSnapshot(), ...part })
      let toastSeq = 0
      const showToast = (toast) => patch({ toast: { ...toast, seq: ++toastSeq } })

      const toggleSelectMode = () => {
        const current = ui.getSnapshot()
        patch({ selectMode: !current.selectMode, selectedIds: [] })
      }
      const exitSelectMode = () => {
        patch({ selectMode: false, selectedIds: [] })
      }
      const toggleSessionId = (id) => {
        const current = ui.getSnapshot()
        const set = new Set(current.selectedIds)
        if (set.has(id)) set.delete(id)
        else set.add(id)
        patch({ selectedIds: [...set] })
      }

      const actions = {
        async deleteSessions(ids) {
          if (ids.length === 0) return
          try {
            const data = await post('/delete', { sessionIds: ids })
            const okIds = (data.results ?? []).filter((r) => r.ok).map((r) => r.sessionId)
            const failed = (data.results ?? []).filter((r) => !r.ok)
            if (okIds.length > 0) {
              showToast({
                text: failed.length > 0
                  ? `已移入回收站 ${okIds.length} 个对话，${failed.length} 个跳过（运行中）`
                  : `已将 ${okIds.length} 个对话移入回收站`,
                tone: 'success',
                holdMs: 5000,
                actions: [{ label: '撤销', onClick: () => { void actions.restoreSessions(okIds) } }],
              })
            } else {
              showToast({ text: failed.some((f) => f.error === 'session-live') ? '无法删除：会话正在运行' : '删除失败' })
            }
          } catch (error) {
            showToast({ text: `删除失败：${error.message ?? error}` })
          }
        },
        async restoreSessions(ids) {
          try {
            const data = await post('/restore', { sessionIds: ids })
            const n = (data.results ?? []).filter((r) => r.ok).length
            showToast({ text: n > 0 ? `已恢复 ${n} 个对话` : '恢复失败', tone: n > 0 ? 'success' : undefined })
          } catch (error) {
            showToast({ text: `恢复失败：${error.message ?? error}` })
          }
        },
        restartNow() {
          const current = ui.getSnapshot()
          if (current.restarting) return
          patch({ restarting: true })
          post('/restart', {}).catch((reason) => {
            patch({ restarting: false })
            showToast({ text: `重启失败：${reason instanceof Error ? reason.message : String(reason)}` })
          })
        },
      }

      get('/capabilities')
        .then((caps) => patch({ capabilities: caps }))
        .catch(() => {})

      ctx.effect(() => {
        const style = document.createElement('style')
        style.textContent = CSS
        document.head.appendChild(style)
        return () => { style.remove() }
      }, 'dsh-delete-restart: styles')

      /**
       * 位于 42px Windows 标题栏区域内的全局右上角重启按钮。
       * 在所有页面（插件、设置、对话、首页）均可见。
       * 单击立即重启；悬停显示提示文本。
       *
       * Global top-right restart button inside the 42px Windows caption strip.
       * Visible on every page (Plugins, Settings, Conversations, Home).
       * Single click restarts immediately; hover displays the tooltip.
       */
      function TitlebarRestart() {
        const state = useUi()
        if (state.capabilities !== null && state.capabilities.restart !== true) return null
        const label = state.restarting ? '正在重启应用…' : '重启应用'
        return h(Tooltip, {
          label,
          side: 'bottom',
          align: 'end',
          delayMs: 200,
          portal: true,
        }, h('button', {
          type: 'button',
          className: 'dshdr-titlebar-restart',
          'aria-label': label,
          disabled: state.restarting,
          onClick: () => { actions.restartNow() },
        }, h(IconRefreshOutlineRegular, {
          size: 15,
          className: state.restarting ? 'dshdr-spinning' : undefined,
        })))
      }

      /** 侧边栏头部按钮：切换会话列表内联多选删除模式。 / Sidebar header button: toggle inline multi-select delete mode in the session list. */
      function HeaderManage(props) {
        const state = useUi()
        const label = state.selectMode ? '退出多选删除' : '多选删除对话'
        return h(Tooltip, { label, side: 'bottom', delayMs: 400, portal: true },
          h(Button, {
            'aria-label': label,
            'aria-pressed': state.selectMode,
            className: state.selectMode ? 'dshdr-header-active' : undefined,
            disabled: props.busy,
            onClick: toggleSelectMode,
          }, h(IconTrashOutlineRegular, { size: 15 })))
      }

      /**
       * 每个空闲会话行前部插槽。平时不渲染；多选模式下渲染紧凑的内联勾选框。
       * Leading seat of each idle session row. Renders nothing normally;
       * in multi-select mode renders a compact inline checkbox.
       */
      function RowSelectCheckbox(props) {
        const state = useUi()
        if (!state.selectMode) return null
        const checked = state.selectedIds.includes(props.sessionId)
        return h('button', {
          type: 'button',
          role: 'checkbox',
          'aria-checked': checked,
          'aria-label': checked ? '取消选择此对话' : '选择此对话',
          className: 'dshdr-check-wrap',
          onClick: (event) => {
            event.preventDefault()
            event.stopPropagation()
            toggleSessionId(props.sessionId)
          },
          onPointerDown: (event) => {
            event.stopPropagation()
          },
        }, h('span', {
          className: `dshdr-check${checked ? ' dshdr-check--on' : ''}`,
        }, checked ? h(CheckGlyph) : null))
      }

      /** 多选时固定在左侧边栏底部的紧凑浮动操作条。 / Compact floating bar at the bottom of the left sidebar while multi-selecting. */
      function InlineSelectBar() {
        const state = useUi()
        if (!state.selectMode) return null
        return h(InlineSelectBarInner)
      }
      function InlineSelectBarInner() {
        const state = useUi()
        const snapshot = useSyncExternalStore(sessions.list.subscribe, sessions.list.getSnapshot)
        const [barWidth, setBarWidth] = useState(null)

        useEffect(() => {
          const onKeyDown = (event) => {
            if (event.key === 'Escape') exitSelectMode()
          }
          window.addEventListener('keydown', onKeyDown)
          return () => { window.removeEventListener('keydown', onKeyDown) }
        }, [])

        useEffect(() => {
          const measure = () => {
            const sidebarEl = document.querySelector('[class*="sidebarCol"]')
            if (sidebarEl) {
              const w = Math.round(sidebarEl.getBoundingClientRect().width)
              if (w > 120) setBarWidth(w - 20)
            }
          }
          measure()
          window.addEventListener('resize', measure)
          return () => { window.removeEventListener('resize', measure) }
        }, [])

        const idSet = new Set(snapshot.ids)
        const selectableIds = Object.values(snapshot.byId)
          .filter((row) => idSet.has(row.id) && !row.blank && row.origin !== 'subagent' && !row.parentId && !row.running)
          .map((row) => row.id)

        const selectedSet = new Set(state.selectedIds.filter((id) => selectableIds.includes(id)))
        const count = selectedSet.size
        const allChecked = selectableIds.length > 0 && count === selectableIds.length

        const toggleAll = () => {
          patch({ selectedIds: allChecked ? [] : [...selectableIds] })
        }
        const deleteSelected = async () => {
          const ids = [...selectedSet]
          if (ids.length === 0 || state.deleting) return
          patch({ deleting: true })
          await actions.deleteSessions(ids)
          patch({ deleting: false, selectMode: false, selectedIds: [] })
        }

        return h('div', {
          className: 'dshdr-select-bar',
          role: 'toolbar',
          'aria-label': '批量选择操作',
          style: barWidth !== null ? { width: `${barWidth}px` } : undefined,
        },
        h('span', { className: 'dshdr-select-count' }, `已选 ${count}`),
        h('div', { className: 'dshdr-select-actions' },
          h('button', {
            type: 'button',
            className: 'dshdr-bar-btn',
            disabled: selectableIds.length === 0 || state.deleting,
            onClick: toggleAll,
          }, allChecked ? '全不选' : '全选'),
          h('button', {
            type: 'button',
            className: 'dshdr-bar-btn dshdr-bar-btn--danger',
            disabled: count === 0 || state.deleting,
            onClick: () => { void deleteSelected() },
          }, state.deleting ? '处理中…' : '删除'),
          h('button', {
            type: 'button',
            className: 'dshdr-bar-btn dshdr-bar-close',
            'aria-label': '退出多选',
            disabled: state.deleting,
            onClick: exitSelectMode,
          }, h(CloseGlyph))))
      }

      /** 会话行悬停按钮（order 50）：一键移入回收站。 / Session row hover button (order 50): one-click move to trash. */
      function RowDelete(props) {
        const state = useUi()
        const allowed = typeof props.useSessionAccess === 'function'
          ? props.useSessionAccess(props.sessionId, 'workspace/archiveSession')
          : true
        if (!allowed || state.selectMode) return null
        return h(Tooltip, { label: '移入回收站', side: 'bottom', align: 'end', delayMs: 400, portal: true },
          h('button', {
            type: 'button',
            className: 'dshdr-icon-btn dshdr-icon-btn--danger',
            'aria-label': '删除对话',
            onClick: () => { void actions.deleteSessions([props.sessionId]) },
          }, h(IconTrashOutlineRegular, { size: 14 })))
      }

      /** 行「...」菜单条目（order 500）：提供触控/键盘入口执行同一操作。 / Row "..." menu entry (order 500): touch/keyboard access to the same action. */
      function MenuDelete(props) {
        const [, setOpen] = typeof props.useMenuOpenState === 'function' ? props.useMenuOpenState() : [false, () => {}]
        return h('button', {
          type: 'button',
          role: 'menuitem',
          className: 'dshdr-menu-item',
          onClick: () => { setOpen(false); void actions.deleteSessions([props.sessionId]) },
        }, '删除对话')
      }

      /** shell.overlay：带撤销按钮的临时 Toast 提示。 / shell.overlay: transient toast with undo. */
      function ToastHost() {
        const state = useUi()
        const toast = state.toast
        if (toast === null) return null
        return h(Toast, {
          key: toast.seq,
          text: toast.text,
          tone: toast.tone,
          actions: toast.actions,
          holdMs: toast.holdMs ?? 4000,
          onDone: () => {
            const current = ui.getSnapshot()
            if (current.toast !== null && current.toast.seq === toast.seq) patch({ toast: null })
          },
        })
      }

      ctx.slots.inject('sidebar.workspaces.header.action', () => ctx.slots.register(
        { name: 'sidebar.workspaces.header.action', id: 'quick-manage', order: 100 }, HeaderManage))
      ctx.slots.inject('sidebar.session.row.leading', () => ctx.slots.register(
        { name: 'sidebar.session.row.leading', id: 'quick-select', order: 10 }, RowSelectCheckbox))
      ctx.slots.inject('sidebar.workspaces.session.row.action', () => ctx.slots.register(
        { name: 'sidebar.workspaces.session.row.action', id: 'quick-delete', order: 50 }, RowDelete))
      ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register(
        { name: 'sidebar.workspaces.session.menu.item', id: 'quick-delete', order: 500 }, MenuDelete))
      ctx.slots.inject('shell.overlay', function* () {
        yield ctx.slots.register({ name: 'shell.overlay', id: 'dshdr.titlebar-restart' }, TitlebarRestart)
        yield ctx.slots.register({ name: 'shell.overlay', id: 'dshdr.select-bar' }, InlineSelectBar)
        yield ctx.slots.register({ name: 'shell.overlay', id: 'dshdr.toast' }, ToastHost)
      })
    }

    exports.name = name
    exports.inject = inject
    exports.apply = apply
    return module.exports
  },
})
