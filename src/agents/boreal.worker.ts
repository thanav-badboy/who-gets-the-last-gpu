import { createBoreal } from './boreal';
import { serve } from './serve';
// The simulated disk state is fixed when the worker is spawned.
serve(createBoreal(self.name === 'checkpoint-intact'));
