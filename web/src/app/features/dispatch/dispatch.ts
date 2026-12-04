import {afterNextRender, Component, computed, inject, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {DatePipe} from '@angular/common';
import {DispatchStore} from './dispatch.store';
import {schedule, Status, statusText} from './orders';
import {Session} from './session';

@Component({
  selector: 'app-dispatch', imports: [FormsModule, DatePipe], providers: [DispatchStore],
  templateUrl: './dispatch.html'
})
export class Dispatch {
  readonly session = inject(Session);
  readonly store = inject(DispatchStore);
  readonly statusText = statusText;
  readonly filter = signal<Status | ''>('');
  readonly search = signal('');
  readonly panel = signal<'list' | 'new' | 'detail'>('list');
  readonly confirmingCancel = signal(false);
  readonly timezone = signal('');
  readonly selected = computed(() => this.store.orders().find(o => o.id === this.store.selected()));
  readonly visible = computed(() => {
    const term = this.search().trim().toLocaleLowerCase();
    return this.store.orders().filter(o => (!this.filter() || o.status === this.filter()) &&
      [o.client, o.service, o.address, o.assignment?.unitId].some(v => v?.toLocaleLowerCase().includes(term)));
  });
  draft = {client: '', service: '', address: ''};
  assignment = {unitId: '', starts: '', ends: ''};
  file: File | null = null;

  constructor() {
    afterNextRender(() => {
      this.timezone.set(Intl.DateTimeFormat().resolvedOptions().timeZone);
      void this.store.load();
    });
  }

  select(id: string) {
    if (this.store.selected() !== id) {
      this.assignment = {unitId: '', starts: '', ends: ''};
      this.file = null;
      this.confirmingCancel.set(false);
    }
    this.panel.set('detail');
    void this.store.select(id);
  }

  async create() {
    const body = {client: this.draft.client.trim(), service: this.draft.service.trim(), address: this.draft.address.trim()};
    if (!body.client || !body.service || !body.address) return;
    if (await this.store.create(body)) {
      this.draft = {client: '', service: '', address: ''};
      this.assignment = {unitId: '', starts: '', ends: ''};
      this.file = null;
      this.confirmingCancel.set(false);
      this.panel.set('detail');
    }
  }

  assign() {
    const order = this.selected();
    if (order) void this.store.assign(order, () => schedule(this.assignment.unitId, this.assignment.starts, this.assignment.ends));
  }
}
