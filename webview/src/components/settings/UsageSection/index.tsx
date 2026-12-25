import { UsageDashboardSection } from '../../UsageStatistics/UsageDashboardSection';
import styles from './style.module.less';

const UsageSection = () => {
  return (
    <div className={styles.configSection}>
      <UsageDashboardSection />
    </div>
  );
};

export default UsageSection;
