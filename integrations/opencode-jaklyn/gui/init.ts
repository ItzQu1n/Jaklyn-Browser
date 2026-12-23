import plugin from '@opencode/plugin';
import ui from '@opencode/ui';

/**
 * GUI half of opencode-jaklyn.
 * It has no socket access of its own - everything goes through the server
 * half over RPC (`Server.RpcAsync('jaklyn', ...)`).
 */

interface Tab {
  id: number;
  title: string;
  url: string;
}

interface State {
  loading: boolean;
  error: string;
  tabs: Tab[];
  title: string;
  url: string;
  text: string;
}

export default plugin.defineWindow((ctx) => {
  const Server = ctx.GetService('Server');
  const Layout = ctx.GetService('Layout');
  const changed = ctx.CreateSignal();

  let state: State = { loading: false, error: '', tabs: [], title: '', url: '', text: '' };

  const refresh = async (): Promise<void> => {
    state = { ...state, loading: true, error: '' };
    changed.Fire();

    const list = await Server.RpcAsync('jaklyn', 'tabs', {});
    if (!list.ok) {
      state = {
        ...state,
        loading: false,
        error: list.error ?? 'Jaklyn is not reachable. Is the AI tools bridge on?',
      };
      changed.Fire();
      return;
    }

    const read = await Server.RpcAsync('jaklyn', 'read', {});
    const page = read.ok ? (read.json as { title?: string; url?: string; text?: string }) : {};
    state = {
      loading: false,
      error: '',
      tabs: (list.json as { tabs?: Tab[] }).tabs ?? [],
      title: page.title ?? '',
      url: page.url ?? '',
      text: page.text ?? '',
    };
    changed.Fire();
  };

  ctx.AddCommand({
    id: 'open',
    title: 'Jaklyn: Open panel',
    bind: 'mod+shift+j',
    run: () => Layout.TogglePanel('tabs'),
  });

  ctx.AddCommand({
    id: 'refresh',
    title: 'Jaklyn: Refresh tabs',
    run: () => void refresh(),
  });

  ctx.AddPanel({
    id: 'tabs',
    title: 'Jaklyn',
    render: (view) =>
      view.Memo('jaklyn-tabs', `${changed.Version()}:${state.loading}`, () => {
        const children = [
          ui.row({ gap: 8, align: 'center' }, [
            ui.text('Jaklyn browser', { weight: 'semibold' }),
            ui.badge({ text: `${state.tabs.length} tabs`, variant: 'accent' }),
            ui.button({
              text: state.loading ? 'Loading…' : 'Refresh',
              size: 'small',
              disabled: state.loading,
              onPress: view.Handler(() => void refresh()),
            }),
          ]),
          ...(state.error ? [ui.text(state.error, { color: 'status-danger' })] : []),
          ...state.tabs.map((tab) =>
            ui.text(`#${tab.id} ${tab.title || tab.url}`, { size: 12, color: 'text-weak' }),
          ),
          ...(state.text
            ? [
                ui.frame(
                  {
                    direction: 'col',
                    w: 'full',
                    pad: 12,
                    gap: 6,
                    fill: 'surface-1',
                    border: 'border-weak',
                    borderWidth: 1,
                  },
                  [
                    ui.text(state.title || state.url, { size: 12, weight: 'semibold' }),
                    ui.text(state.text.slice(0, 4000), { size: 12 }),
                  ],
                ),
              ]
            : [ui.text('Open the Jaklyn browser, then press Refresh.', { size: 12, color: 'text-weak' })]),
        ];

        return ui.col({ w: 'full', pad: 16, gap: 12, fill: 'bg-base' }, children);
      }),
  });
});
