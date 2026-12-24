import React from 'react';
import { JobGate } from '@/components/JobGate';
import { DocumentFlow } from '@/components/DocumentFlow';
import { CvPreview } from '@/components/DocumentPreview';
import { CvNotes } from '@/components/CvNotes';
import { api } from '@/lib/api';
import type { CvContent, JobDetail } from '@/lib/api';
import { cvEditsFrom } from '@/lib/stagedEdits';

// Your tailored CV, start to finish on one screen: it is built on confirmation,
// shown for you to read, then you add points and press Update once. See
// DocumentFlow for the steps.
export default function CvStep() {
  return <JobGate>{(job, id) => <CvBody job={job} id={id} />}</JobGate>;
}

function CvBody({ job, id }: { job: JobDetail; id: string }) {
  return (
    <DocumentFlow<CvContent>
      job={job}
      jobId={id}
      noun="CV"
      docKey="cv"
      queryKey="cv"
      generate={() => api.generateCv(id)}
      loadContent={() => api.getCv(id)}
      save={(content, staged, { allowExtraPage }) => api.saveCv(id, cvEditsFrom(content, staged), allowExtraPage)}
      renderPreview={(content) => <CvPreview content={content} />}
      renderNotes={(content) => <CvNotes notes={content.notes} />}
      suggestionDoc="cv"
      nextLabel="Next: cover letter"
      nextTo={`/job/${id}/letter`}
      editPath={`/cv/${id}`}
      progressSteps={[
        { label: 'Pulling your strongest matches', estimatedMs: 25000 },
        { label: 'Writing the draft', estimatedMs: 35000 },
        { label: 'Formatting the PDF', estimatedMs: 30000 },
      ]}
    />
  );
}
