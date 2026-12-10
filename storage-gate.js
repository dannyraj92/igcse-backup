// Backups need a matching database and upload tree. Normal requests/workers can
// run together; an exclusive backup waits for them and pauses new work briefly.
function createStorageGate() {
  let readers = 0;
  let writing = false;
  const queue = [];
  function drain() {
    if (writing || !queue.length) return;
    if (queue[0].exclusive) {
      if (readers) return;
      writing = true;
      run(queue.shift());
      return;
    }
    while (queue.length && !queue[0].exclusive && !writing) {
      readers++;
      run(queue.shift());
    }
  }
  function run(job) {
    Promise.resolve().then(job.task).then(job.resolve, job.reject).finally(() => {
      if (job.exclusive) writing = false;
      else readers--;
      drain();
    });
  }
  function enter(exclusive, task) {
    return new Promise((resolve, reject) => {
      queue.push({ exclusive, task, resolve, reject });
      drain();
    });
  }
  return {
    withShared: (task) => enter(false, task),
    withExclusive: (task) => enter(true, task),
  };
}

module.exports = { createStorageGate };
