// The window side of the hello app: one page that shows the count and a button.
import { app, start } from '/framework/core.js';
import shell from '/framework/shell.js';

app.brand = { name: 'Hello', about: 'The smallest Project Framework app.' };
app.register(shell);
app.register({
  id: 'counter', title: 'Counter', icon: 'plus', page: true,
  render: () => `<div class="empty"><h2 style="font-size:64px">${app.S.count}</h2>
    <button class="btn primary" data-act="counter.add">Add one</button></div>`,
  actions: { add: () => app.send({ type: 'add', by: 1 }) },
  keys: { ' ': ['Add one', () => app.send({ type: 'add', by: 1 })] },
});
start();
