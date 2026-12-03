import { Section } from './Section';

interface StructureSectionProps {
  preserveFolderStructure: boolean;
  includeParentFolderName: boolean;
  onPreserveFolderStructureChange: (value: boolean) => void;
  onIncludeParentFolderNameChange: (value: boolean) => void;
}

export function StructureSection({
  preserveFolderStructure,
  includeParentFolderName,
  onPreserveFolderStructureChange,
  onIncludeParentFolderNameChange,
}: StructureSectionProps) {
  return (
    <Section
      step="02"
      title="Folders and filenames"
      description="These settings are independent and can both be on. Colliding output names get a numeric suffix. Existing files are never overwritten."
    >
      <div className="choices">
        <label className="choice">
          <input
            type="checkbox"
            checked={preserveFolderStructure}
            onChange={(event) => onPreserveFolderStructureChange(event.target.checked)}
          />
          <span>
            <strong>Preserve folder structure</strong>
            <small>Recreate the original nested folders inside the output directory.</small>
          </span>
        </label>
        <label className="choice">
          <input
            type="checkbox"
            checked={includeParentFolderName}
            onChange={(event) => onIncludeParentFolderNameChange(event.target.checked)}
          />
          <span>
            <strong>Include parent folder name</strong>
            <small>Prepend the immediate parent folder to each output filename.</small>
          </span>
        </label>
      </div>
      <p className="example">Saleh/01.png and Arad/01.png become Saleh-01.jpg and Arad-01.jpg when the parent name is included.</p>
    </Section>
  );
}
