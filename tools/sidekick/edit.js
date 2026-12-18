async function openEditor() {
  const host = window.location.hostname.match(/^[a-z0-9-]+--([a-z0-9-]+)--([a-z0-9-]+)\.aem\.(page|live)$/);
  let [, site, org] = host || [];
  if (['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
    const params = new URLSearchParams(window.location.search);
    org = params.get('org');
    site = params.get('site');
  }
  const name = /^[a-z0-9][a-z0-9-]*$/;
  if (!name.test(org || '') || !name.test(site || '')) {
    throw new Error('An AEM site hostname or local org and site parameters are required.');
  }
  const path = window.location.hash.slice(1);
  if (!/^\/[^?#]*$/.test(path)) throw new Error('Expected #/<content-path>.');
  const url = new URL(path, window.location.origin);
  if (url.origin !== window.location.origin || path.includes('\\')) {
    throw new Error('The content path must belong to this site.');
  }
  let pathname = url.pathname.replace(/\.(plain\.html|html|json)$/, '');
  if (pathname.endsWith('/')) pathname += 'index';

  const configResponse = await fetch('/sc.setup.json');
  if (!configResponse.ok) throw new Error(`Reading editor mappings failed (${configResponse.status}).`);
  const config = await configResponse.json();
  if (!Array.isArray(config.pages)) throw new Error('Editor mappings must contain a pages array.');
  const documentPath = config.pages.find((page) => page.path === pathname)?.document || pathname;
  const sourceUrl = new URL(`${documentPath}.json`, window.location.origin);
  if (sourceUrl.origin !== window.location.origin || !documentPath.startsWith('/')) {
    throw new Error('The mapped document must belong to this site.');
  }

  const response = await fetch(sourceUrl);
  let structured = false;
  if (response.ok) {
    const content = await response.json();
    structured = typeof content.metadata?.schemaName === 'string'
      && !!content.metadata.schemaName.trim()
      && !!content.data
      && typeof content.data === 'object'
      && !Array.isArray(content.data);
  } else if (response.status !== 404) {
    throw new Error(`Reading the content source failed (${response.status}).`);
  }

  const editor = structured ? 'form' : 'edit';
  const targetPath = structured ? documentPath : pathname;
  window.location.replace(`https://da.live/${editor}#/${org}/${site}${targetPath}`);
}

openEditor().catch((error) => {
  console.error('Sidekick editor routing failed', error);
  const status = document.querySelector('[role="status"]');
  status.textContent = status.dataset.errorMessage;
  status.setAttribute('role', 'alert');
});
