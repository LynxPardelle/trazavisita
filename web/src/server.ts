import { AngularAppEngine, createRequestHandler } from '@angular/ssr';

const angular = new AngularAppEngine();
export const reqHandler = createRequestHandler((request: Request) => angular.handle(request));
