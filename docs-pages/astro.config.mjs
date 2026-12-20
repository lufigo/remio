import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// Served from GitHub Pages next to the landing page in site/ (D-085), pages.yml copies dist/ to _site/docs.
export default defineConfig({
	site: 'https://lufigo.github.io',
	base: '/remio/docs',
	integrations: [
		starlight({
			title: { cs: 'remio – dokumentace', en: 'remio docs' },
			defaultLocale: 'root',
			locales: {
				root: { label: 'Čeština', lang: 'cs' },
				en: { label: 'English', lang: 'en' },
			},
			social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/lufigo/remio' }],
			// Pages within a group are ordered by `sidebar.order` in their frontmatter.
			sidebar: [
				{ label: 'Úvod', translations: { en: 'Introduction' }, items: [{ autogenerate: { directory: 'start' } }] },
				{ label: 'Instalace serveru', translations: { en: 'Server installation' }, items: [{ autogenerate: { directory: 'install' } }] },
				{ label: 'Nastavení serveru', translations: { en: 'Server configuration' }, items: [{ autogenerate: { directory: 'config' } }] },
				{ label: 'Provoz serveru', translations: { en: 'Running the server' }, items: [{ autogenerate: { directory: 'operations' } }] },
				{ label: 'Instalace aplikací', translations: { en: 'Installing the apps' }, items: [{ autogenerate: { directory: 'apps' } }] },
				{ label: 'Úkoly', translations: { en: 'Tasks' }, items: [{ autogenerate: { directory: 'tasks' } }] },
				{ label: 'Poznámky', translations: { en: 'Notes' }, items: [{ autogenerate: { directory: 'notes' } }] },
				{ label: 'Kalendář', translations: { en: 'Calendar' }, items: [{ autogenerate: { directory: 'calendar' } }] },
				{ label: 'Další', translations: { en: 'More' }, items: [{ autogenerate: { directory: 'more' } }] },
			],
		}),
	],
});
