import {afterNextRender, Component, inject} from '@angular/core';
import {Dispatch} from '../dispatch/dispatch';
import {Session} from '../dispatch/session';
import {HealthStore} from './health.store';

@Component({
  selector: 'app-workspace', imports: [Dispatch], providers: [HealthStore], templateUrl: './workspace.html'
})
export class Workspace {
  readonly session = inject(Session);
  readonly health = inject(HealthStore);
  constructor() {
    afterNextRender(() => {
      void this.session.finishLogin();
      void this.health.refresh();
    });
  }
}
