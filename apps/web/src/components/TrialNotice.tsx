import { useEffect, useState } from 'react';
import { Button, Modal, Typography } from 'antd';

const NOTICE_INTERVAL = 20 * 60 * 1000;

export function TrialNotice() {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    const timer = window.setInterval(() => setOpen(true), NOTICE_INTERVAL);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <Modal
      title="试用提示"
      open={open}
      onCancel={() => setOpen(false)}
      footer={
        <Button type="primary" onClick={() => setOpen(false)}>
          我知道了
        </Button>
      }
      width={420}
      centered
    >
      <Typography.Text>试用版本，有问题和建议要跟我说哦！</Typography.Text>
    </Modal>
  );
}
