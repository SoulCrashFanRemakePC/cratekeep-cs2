import React, { useState } from 'react';
import { Button } from '../../components/ui.js';
import { engine } from '../../lib/engine.js';
import { failureText } from '../../lib/workshop.js';

/** The first thing a new person sees: what signing in gives, what stays here, and two things to do without it. */
export function Welcome({ onSignIn, onBrowse }: { onSignIn: () => void; onBrowse: () => void }): React.JSX.Element {
  const [note, setNote] = useState<string | null>(null);
  const demo = (): void => {
    setNote('Opening the demo in its own window.');
    void engine.openDemo().catch((failure: unknown) => setNote(failureText(failure)));
  };
  return (
    <div className="ck-welcome">
      <h2>Bring in your inventory</h2>
      <p>Sign in to Steam and Cratekeep reads what you own, storage units included, then keeps it priced, sorted and accounted for. Add as many accounts as you have.</p>
      <p>Your sign-in and everything it reads stay on this computer. There is no Cratekeep account and no server behind it.</p>
      <div className="ck-welcome-actions">
        <Button variant="primary" icon="plus" size="lg" onClick={onSignIn}>Add a Steam account</Button>
        <Button size="lg" onClick={onBrowse}>Browse the market</Button>
        <Button size="lg" onClick={demo}>Try the demo</Button>
      </div>
      <p className="ck-quiet" role="status">{note ?? 'Neither the market nor the demo needs a sign-in. The demo has made-up accounts and real prices.'}</p>
    </div>
  );
}
