<script lang="ts">
	import { competitionBell, bellMark } from '$lib/components/competitionBell'
	import '../app.css';
	import SettingsModal from '$lib/components/SettingsModal.svelte';
	import ToastStack from '$lib/components/ToastStack.svelte';
	import { openSettingsModal, startSettingsSync, preferenceConflict } from '$lib/stores/settings';
	import { completedEntries } from '$lib/stats/circuit';
	import WorkoutSummaryModal from '$lib/stats/WorkoutSummaryModal.svelte';
	import { loadPendingCount, shares } from '$lib/stores/shares';
	import { pushToast } from '$lib/stores/toasts';
	import {
		clearSummaryDraft,
		closeSummaryModal,
		openSummaryModal,
		setSummaryEntries,
		summaryEntries,
		summaryMetadata,
		summaryRpe,
		summaryModalOpen
	} from '$lib/stats/summaryStore';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import ActionMenu from '$lib/components/ActionMenu.svelte';

	let { children } = $props();
	let menuOpen = $state(false);
	let summarySaving = $state(false);
	let summarySaveError = $state('');
	let pendingShareCount = $derived($shares.count ?? 0);

	const openSettings = () => {
		openSettingsModal();
		menuOpen = false;
	};
	const openSummary = () => {
		openSummaryModal();
		menuOpen = false;
	};
	const toggleMenu = () => (menuOpen = !menuOpen);
	const closeMenu = () => (menuOpen = false);

	const handleSummaryClose = ({ entries: nextEntries }: { entries: any[] }) => {
		if (summarySaving) return;
		if (Array.isArray(nextEntries)) {
			setSummaryEntries(nextEntries);
		}
		closeSummaryModal();
		summarySaveError = '';
	};

	onMount(()=>startSettingsSync(page.data.sessionUserId));

	onMount(() => {
		const outside = (event: PointerEvent) => {
			if (!(event.target as HTMLElement).closest('.topbar')) closeMenu();
		};
		document.addEventListener('pointerdown', outside);
		loadPendingCount();

		return () => document.removeEventListener('pointerdown', outside);
	});

	const saveCompleted = async (entries: any[]): Promise<string | null> => {
		const meta = $summaryMetadata ?? {};
		if (summarySaving || !entries?.length) return null;
		summarySaving = true;
		summarySaveError = '';
		setSummaryEntries(entries);
		try {
			const res = await fetch('/api/completed-workouts', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					expectedUserId: meta.userId,
					workoutId: meta.workoutId ?? null,
					wodSource: meta.wodSource,
					plannedWorkoutId: meta.plannedWorkoutId ?? null,
					title: meta.title ?? 'Workout',
					startedAt: meta.startedAt ?? null,
					finishedAt: meta.finishedAt ?? Date.now(),
					durationSeconds: meta.durationSeconds ?? null,
					rpe: $summaryRpe,
					tags: entries.some(row => row.prescription || row.tasks) ? ['WOD'] : [],
					entries: completedEntries(entries, meta.phaseSeconds)
				})
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(data?.error ?? 'Failed to save workout');
			}
			const id = data?.item?.id ? String(data.item.id) : '';
			if (!id) throw new Error('The server did not confirm the saved session.');
			closeSummaryModal();
			clearSummaryDraft();
			pushToast('Session saved to History.', 'success', 3200, {
				label: 'Open history',
				onClick: () => {
					if (id) {
						window.location.href = `/history#cw-${encodeURIComponent(id)}`;
						return;
					}
					window.location.href = '/history';
				}
			});
			return id || null;
		} catch (err) {
			console.warn('Failed to save completed workout', err);
			summarySaveError = err instanceof Error ? err.message : 'Failed to save session';
			return null;
		} finally {
			summarySaving = false;
		}
	};
</script>

<svelte:head>
	<link
		rel="stylesheet"
		href="/icons/remixicon.css"
	/>
</svelte:head>

<svelte:window onkeydown={(event) => {
	if (event.key === 'Escape' && menuOpen && !event.defaultPrevented) {
		closeMenu();
		document.querySelector<HTMLButtonElement>('.menu-toggle')?.focus();
	}
}} />

<div class="app-shell">
	<header class="topbar">
	<a class="brand" href="/" onclick={closeMenu} aria-label="KB Suite home">
		<svg class="brand-mark" aria-hidden="true" viewBox="0 0 40 40">
			<path fill="currentColor" fill-rule="evenodd" d={competitionBell} />
			<path fill="var(--color-on-accent)" d={bellMark} />
		</svg>
		<span class="brand-name">KB Suite</span>
	</a>
	<button class="menu-toggle" aria-label="Toggle navigation" type="button" onclick={toggleMenu} aria-expanded={menuOpen} aria-controls="main-navigation">
		<i class={menuOpen ? 'ri-close-line' : 'ri-menu-line'} aria-hidden="true"></i>
	</button>
	<nav id="main-navigation" aria-label="Main navigation" class={{ open: menuOpen }}>
		<a href="/" aria-current={page.url.pathname === '/' ? 'page' : undefined} onclick={closeMenu}>Home</a>
		<a href="/plan" aria-current={page.url.pathname === '/plan' ? 'page' : undefined} onclick={closeMenu}>
			Planner
			{#if pendingShareCount > 0}<span class="pill">{pendingShareCount}</span>{/if}
		</a>
		<a href="/wod" aria-current={page.url.pathname === '/wod' ? 'page' : undefined} onclick={closeMenu}>WOD</a>
		<a href="/programs" aria-current={page.url.pathname === '/programs' ? 'page' : undefined} onclick={closeMenu}>Programs</a>
		<a href="/workouts" aria-current={page.url.pathname === '/workouts' ? 'page' : undefined} onclick={closeMenu}>Workouts</a>
		<a href="/history" aria-current={page.url.pathname === '/history' ? 'page' : undefined} onclick={closeMenu}>History</a>
		<div class="train-nav" >
			<ActionMenu label="Train" icon="ri-play-fill">
				<a href="/timer" aria-current={page.url.pathname === '/timer' ? 'page' : undefined} onclick={closeMenu}>Timer</a>
				<a href="/counter" aria-current={page.url.pathname === '/counter' ? 'page' : undefined} onclick={closeMenu}>Rep Counter</a>
				<a href="/big-picture" aria-current={page.url.pathname === '/big-picture' ? 'page' : undefined} onclick={closeMenu}>Big Picture</a>
				{#if $summaryEntries.length > 0}<button type="button" onclick={openSummary}>Workout summary</button>{/if}
			</ActionMenu>
		</div>
		<div class="nav-utilities">
			<a href="/auth" aria-current={page.url.pathname === '/auth' ? 'page' : undefined} onclick={closeMenu}><i class="ri-user-3-line" aria-hidden="true"></i>Account</a>
			<button class="settings-btn" type="button" aria-label="Settings" title="Settings" onclick={openSettings}><i class="ri-settings-3-line" aria-hidden="true"></i><span class="settings-label">Settings</span></button>
		</div>
	</nav>
	</header>

	{#if $preferenceConflict}
    <aside class="preference-conflict" role="status">
      <span>Preferences changed in both places ({$preferenceConflict.fields.join(', ')}).</span>
      <button onclick={()=> $preferenceConflict?.choose(false)}>Use account</button>
      <button onclick={()=> $preferenceConflict?.choose(true)}>Keep device</button>
    </aside>
  {/if}
  <main class="page">{@render children()}</main>
	<SettingsModal />
	<WorkoutSummaryModal
		open={$summaryModalOpen}
		entries={$summaryEntries}
		saving={summarySaving}
		saveError={summarySaveError}
		onClose={handleSummaryClose}
		onSave={({ entries }) => saveCompleted(entries)}
	/>
	<ToastStack />
</div>

<style>
  .preference-conflict { display:flex; flex-wrap:wrap; gap:.6rem; padding:.75rem; align-items:center; background:var(--color-surface-2); }
  .app-shell { min-height: 100vh; }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: clamp(1.5rem, 4vw, 3.5rem);
    padding: 0 max(var(--page-gutter), (100% - var(--max-content)) / 2);
    position: sticky;
    top: 0;
    z-index: 9;
    background: var(--color-surface-1);
    border-bottom: 1px solid var(--color-border);
  }
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    color: var(--color-text-primary);
    font: 700 1.33rem var(--font-display);
    letter-spacing: -0.06em;
    white-space: nowrap;
  }
  .brand-mark { width: 32px; height: 32px; color: var(--color-accent); }
  nav, .nav-utilities, nav > a, .nav-utilities a, .settings-btn {
    display: flex;
    align-items: center;
  }
  nav { flex: 1; gap: clamp(0.7rem, 2.1vw, 2rem); }
  nav > a, .nav-utilities a, .settings-btn {
    position: relative;
    min-height: 62px;
    gap: 0.48rem;
    font-weight: 550;
    font-size: 0.875rem;
    color: var(--color-text-muted);
  }
  nav > a[aria-current], .nav-utilities a[aria-current], nav a:hover, .settings-btn:hover {
    color: var(--accent-ink);
  }
  nav > a[aria-current]::after, .nav-utilities a[aria-current]::after {
    content: '';
    position: absolute;
    inset: auto 0 -1px;
    height: 3px;
    background: var(--color-accent);
  }
  .nav-utilities { gap: 1.2rem; }
  .nav-utilities i { font-size: 1.12rem; }
  .settings-btn { border: 0; padding: 0; background: transparent; }
  .settings-btn i { font-size: 1.25rem; }
  .train-nav { margin-left: auto; }
  .train-nav :global(summary) {
    background: var(--color-accent);
    color: var(--color-on-accent);
    border: 0;
    font-weight: 650;
    min-height: 36px;
    padding: 0.5rem 0.8rem;
    gap: 0.45rem;
  }
  .train-nav :global(summary:hover) { background: var(--color-accent-hover); color: var(--color-on-accent-hover); }
  .train-nav :global(a[aria-current]) { color: var(--accent-ink); background: var(--tint); }
  .pill {
    padding: 0.12rem 0.4rem;
    border-radius: 6px;
    font-size: 0.72rem;
    background: var(--color-accent);
    color: var(--color-on-accent);
  }
  .menu-toggle, .settings-label { display: none; }
  @media (min-width: 901px) and (max-width: 1090px) {
    .topbar { gap: 1.65rem; }
    nav { gap: .95rem; }
    .nav-utilities { gap: .9rem; }
  }
  @media (max-width: 900px), (max-height: 600px) and (max-width: 1200px) {
    .topbar { flex-wrap: wrap; gap: 0; padding: 0 0.85rem; }
    .brand { height: 52px; font-size: 1.18rem; }
    .brand-mark { width: 28px; height: 28px; }
    .menu-toggle {
      display: grid;
      place-items: center;
      background: transparent;
      color: var(--color-text-primary);
      border: none;
      min-height: 48px;
      min-width: 48px;
      margin-right: -0.6rem;
      font-size: 1.4rem;
    }
    nav {
      display: none;
      flex: 1 0 100%;
      max-height: calc(100dvh - 54px);
      overflow-y: auto;
      padding: 0.45rem 0;
      border-top: 1px solid var(--color-border);
      gap: 0.25rem;
    }
    nav.open { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    nav > a, .nav-utilities a, .settings-btn {
      min-height: 44px;
      border-radius: var(--radius-control);
      padding: 0.55rem 0.75rem;
      font-size: 0.93rem;
      color: var(--color-text-primary);
    }
    nav > a[aria-current], .nav-utilities a[aria-current] { background: var(--tint); }
    nav > a[aria-current]::after, .nav-utilities a[aria-current]::after { display: none; }
    .train-nav, .nav-utilities { grid-column: 1 / -1; width: 100%; }
    .train-nav :global(.action-options) {
      position: static;
      width: 100%;
      max-width: none;
      box-shadow: none;
      margin-top: 0.3rem;
    }
    .train-nav :global(summary) { min-height: 44px; justify-content: flex-start; }
    .train-nav :global(summary i:last-child) { margin-left: auto; }
    .settings-label { display: inline; }
    .nav-utilities { gap: 0.25rem; }
    .nav-utilities > * { flex: 1; }
  }
</style>
