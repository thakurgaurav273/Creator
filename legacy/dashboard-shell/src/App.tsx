/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export default function App() {
  const params = new URLSearchParams(window.location.search);
  const initialSrc =
    params.get('view') === 'directory'
      ? '/grovyn-creators-directory.html'
      : '/grovyn-creator-workspace.html';

  return (
    <iframe
      src={initialSrc}
      title="Grovyn Creator Network and Workspace"
      allow="clipboard-write; clipboard-read; web-share"
      className="block h-screen w-screen border-0 bg-[#F4EEE1]"
    />
  );
}
