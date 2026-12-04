import {Routes} from '@angular/router';

const loadWorkspace = () => import('./features/workspace/workspace').then(m => m.Workspace);
export const routes: Routes = [
  {path: '', loadComponent: loadWorkspace},
  {path: 'auth/callback', loadComponent: loadWorkspace},
  {path: '**', redirectTo: ''}
];
