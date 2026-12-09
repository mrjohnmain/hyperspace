/**
 * The Places list: your own cabins and each other village, a feed's or a friend's, with a button
 * to go to each. It opens from the HUD's Places button (or J), which only shows when there's
 * somewhere else to go.
 */

export interface Place {
  key: string;
  kind: 'home' | 'feed' | 'friend';
  title: string;
  /** How many cabins it has. */
  cabins: number;
}

export interface PlacesPanelCallbacks {
  /** The places there are, yours first. */
  places(): readonly Place[];
  /** Goes there. The panel has closed by then. */
  go(key: string): void;
  closed(): void;
}

const KIND_LABEL: Record<Place['kind'], string> = { home: 'Your cabins', feed: 'Feed', friend: 'Shared by a friend' };

export class PlacesPanel {
  readonly root: HTMLElement;
  private readonly list: HTMLUListElement;
  private justOpened = false;

  constructor(
    parent: HTMLElement,
    private readonly callbacks: PlacesPanelCallbacks,
    private readonly doc: Document = parent.ownerDocument,
  ) {
    this.root = doc.createElement('section');
    this.root.id = 'places';
    this.root.hidden = true;
    this.root.tabIndex = -1;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'places-title');
    const head = doc.createElement('div');
    head.className = 'panel-head';
    const title = doc.createElement('h2');
    title.id = 'places-title';
    title.textContent = 'Places';
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'quiet';
    close.textContent = 'Close';
    close.addEventListener('click', () => this.close());
    head.append(title, close);
    const hint = doc.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Each feed and each friend sharing links with you has a village of its own. Go to one, or back to your own cabins.';
    this.list = doc.createElement('ul');
    this.list.className = 'sites places-list';
    this.root.append(head, hint, this.list);
    this.root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        this.close();
      }
    });
    parent.append(this.root);
    // A press anywhere else dismisses it.
    doc.addEventListener('mousedown', (event) => {
      if (this.justOpened || !this.isOpen || this.root.contains(event.target as Node)) return;
      this.close();
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.render();
    this.root.hidden = false;
    this.justOpened = true;
    setTimeout(() => {
      this.justOpened = false;
    });
    // The first place to go, rather than the panel, so that Enter goes there straight away.
    (this.list.querySelector('button') ?? this.root).focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.hidden = true;
    this.callbacks.closed();
  }

  private render(): void {
    this.list.replaceChildren(
      ...this.callbacks.places().map((place) => {
        const item = this.doc.createElement('li');
        const text = this.doc.createElement('div');
        text.className = 'site';
        const name = this.doc.createElement('strong');
        name.textContent = place.title;
        const detail = this.doc.createElement('small');
        const count = `${place.cabins} cabin${place.cabins === 1 ? '' : 's'}`;
        detail.textContent = place.kind === 'home' ? count : `${KIND_LABEL[place.kind]} · ${count}`;
        text.append(name, detail);
        const go = this.doc.createElement('button');
        go.type = 'button';
        go.textContent = place.kind === 'home' ? 'Go home' : 'Go there';
        go.setAttribute('aria-label', `Go to ${place.title}`);
        go.addEventListener('click', () => {
          this.close();
          this.callbacks.go(place.key);
        });
        item.append(text, go);
        return item;
      }),
    );
  }
}
